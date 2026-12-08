import { Pool } from 'pg';
import { getTestPool } from './helpers/test-environment';
import { runMigrations } from '../../src/database/migrations/migrator';
import { loadCatalogs } from '../../src/database/migrations/load_catalogs';
import { MatchmakingService } from '../../src/modules/matchmaking/matchmaking.service';
import { ChatService } from '../../src/modules/chat/chat.service';
import { MediaService } from '../../src/modules/media/media.service';
import { MediaRepository } from '../../src/modules/media/media.repository';
import { MemoryStorageProvider } from '../../src/shared/storage/storage.provider';
import { FeedExtrasService } from '../../src/modules/feed/feed.extras';
import { MarketplaceService } from '../../src/modules/marketplace/marketplace.service';
import { WikiService } from '../../src/modules/wiki/wiki.service';
import { CarpoolingService } from '../../src/modules/carpooling/carpooling.service';

function makePng(width = 100, height = 80): Buffer {
  const buf = Buffer.alloc(32);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

describe('Real PostgreSQL End-to-End Functional Flows (Matchmaking, Chat, Media, Feed, Marketplace, Wiki, Carpooling)', () => {
  let pool: Pool;
  const userA = 'aaaaaaaa-1111-4111-8111-111111111111';
  const userB = 'bbbbbbbb-2222-4222-8222-222222222222';
  const userC = 'cccccccc-3333-4333-8333-333333333333';

  beforeAll(async () => {
    pool = getTestPool();
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await runMigrations(pool);
    await loadCatalogs(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await pool.query('DELETE FROM users');
    await pool.query(
      `INSERT INTO users (id, full_name, email, password_hash, role, professional_school_id, current_academic_cycle, credits_balance, has_accepted_terms)
       VALUES
         ($1, 'Ana Sistemas', 'ana.sistemas@unsch.edu.pe', '$2b$12$hashA', 'student', 20, 7, 5, true),
         ($2, 'Bruno Civil', 'bruno.civil@unsch.edu.pe', '$2b$12$hashB', 'student', 20, 6, 5, true),
         ($3, 'Carla Derecho', 'carla.derecho@unsch.edu.pe', '$2b$12$hashC', 'student', 10, 5, 0, true)`,
      [userA, userB, userC]
    );
  });

  it('Matchmaking + Chat: habilidades reales sin duplicados normalizados, afinidad real, reciprocidad concurrente única y reglas de chat', async () => {
    const mm = new MatchmakingService();
    const chat = new ChatService();

    // 1. Deduplicación normalizada preservando nombre visible
    const sk1 = await mm.addSkill('  Diseño   Gráfico ', 'Diseño', userA);
    const sk2 = await mm.addSkill('diseno grafico', 'Diseño', userB);
    expect(sk1.skill.id).toBe(sk2.skill.id);
    expect(sk2.skill.display_name).toBe('Diseño Gráfico');

    // 2. Perfiles persistentes con escuela real
    const profA = await mm.upsertOwnProfile(userA, {
      title: 'Tesis de Visión Artificial',
      description: 'Busco apoyo en diseño de interfaz y frontend para tesis UNSCH.',
      project_type: 'undergraduate_thesis',
      availability: 'Tardes',
      school_id: 20,
      skills_offered: ['Python', 'SQL'],
      skills_needed: ['Diseño Gráfico', 'React'],
    });
    const profB = await mm.upsertOwnProfile(userB, {
      title: 'Plataforma Estudiantil',
      description: 'Busco apoyo en backend con Python para proyecto universitario.',
      project_type: 'course_project',
      availability: 'Fines de semana',
      school_id: 20,
      skills_offered: ['Diseño Gráfico', 'React'],
      skills_needed: ['Python', 'SQL'],
    });

    // 3. Descubrimiento con afinidad determinista real (100% Alta)
    const discovered = await mm.getDiscoverableProfilesPaginated(userA, { schoolId: 20 });
    expect(discovered.data).toHaveLength(1);
    expect(discovered.data[0].affinity_score).toBe(100);
    expect(discovered.data[0].affinity_level).toBe('Alta');

    // 4. Interés unilateral no habilita chat de Matchmaking
    const like1 = await mm.submitInteraction(userA, profB.id, 'like');
    expect(like1.status).toBe('pending');
    await expect(
      chat.startConversation({ requesterId: userA, peerUserId: userB, origin: 'matchmaking' })
    ).rejects.toMatchObject({ statusCode: 403, errorCode: 'ERR_CHAT_MATCH_REQUIRED' });

    // 5. Doble match recíproco (simulado concurrentemente) produce exactamente 1 relación en matchmaking_matches
    const results = await Promise.allSettled([
      mm.submitInteraction(userB, profA.id, 'like'),
      mm.submitInteraction(userB, profA.id, 'like'),
    ]);
    expect(results.some((r) => r.status === 'fulfilled' && r.value.status === 'accepted')).toBe(true);

    const matchesCount = (await pool.query('SELECT COUNT(*)::int AS n FROM matchmaking_matches')).rows[0].n;
    expect(matchesCount).toBe(1);

    // 6. Chat habilitado por Matchmaking, tercero rechazado, idempotencia y bloqueo
    const conv = await chat.startConversation({ requesterId: userA, peerUserId: userB, origin: 'matchmaking' });
    const msg1 = await chat.sendMessage({
      conversationId: conv.conversation_id,
      senderId: userA,
      body: 'Hola Bruno, coordinemos el proyecto',
      clientMessageId: 'real-idem-1',
    });
    const msg1Retry = await chat.sendMessage({
      conversationId: conv.conversation_id,
      senderId: userA,
      body: 'Hola Bruno, coordinemos el proyecto',
      clientMessageId: 'real-idem-1',
    });
    expect(msg1Retry.deduplicated).toBe(true);
    expect(msg1Retry.message.id).toBe(msg1.message.id);

    // Tercero rechazado
    await expect(
      chat.listMessages({ conversationId: conv.conversation_id, userId: userC })
    ).rejects.toMatchObject({ statusCode: 403, errorCode: 'ERR_CHAT_FORBIDDEN' });

    // Bloqueo impide nuevos envíos
    await chat.blockUser(userB, userA);
    await expect(
      chat.sendMessage({ conversationId: conv.conversation_id, senderId: userA, body: 'Bloqueado' })
    ).rejects.toMatchObject({ statusCode: 403, errorCode: 'ERR_CHAT_BLOCKED' });
  });

  it('Media + Feed + Marketplace + Wiki + Carpooling: cuotas concurrentes, referencias, créditos e integridad de asientos', async () => {
    const storage = new MemoryStorageProvider();
    const media = new MediaService(new MediaRepository(), storage, {
      quotas: { perUserBytes: 100, globalBytes: 500 },
    });
    const feed = new FeedExtrasService(pool);
    const mp = new MarketplaceService();
    const wiki = new WikiService();
    const carpool = new CarpoolingService();

    // 1. Cuotas concurrentes en Media: dos reservas de 60 B sobre cuota de 100 B -> solo 1 pasa
    const [r1, r2] = await Promise.allSettled([
      media.reserveUpload({ ownerId: userA, purpose: 'feed_image', originalFilename: 'a.png', declaredSizeBytes: 60 }),
      media.reserveUpload({ ownerId: userA, purpose: 'feed_image', originalFilename: 'b.png', declaredSizeBytes: 60 }),
    ]);
    const okReserves = [r1, r2].filter((r) => r.status === 'fulfilled');
    const failReserves = [r1, r2].filter((r) => r.status === 'rejected');
    expect(okReserves).toHaveLength(1);
    expect(failReserves).toHaveLength(1);

    const reservedId = (okReserves[0] as PromiseFulfilledResult<any>).value.id;
    // No se puede adjuntar objeto pendiente
    await expect(
      feed.createRichPost({ userId: userA, content: 'Pendiente', facultyId: 5, schoolId: 20, mediaIds: [reservedId] })
    ).rejects.toMatchObject({ statusCode: 400, errorCode: 'ERR_MEDIA_NOT_READY' });

    // Finalizar con PNG válido -> adjuntar a Feed -> no se puede borrar mientras esté referenciado
    await media.uploadAndFinalize({ mediaId: reservedId, ownerId: userA, buffer: makePng() });
    const post = await feed.createRichPost({
      userId: userA,
      content: 'Foto real del campus',
      facultyId: 5,
      schoolId: 20,
      mediaIds: [reservedId],
      clientRequestId: 'feed-real-1',
    });
    await expect(media.deleteMedia(reservedId, userA)).rejects.toMatchObject({
      statusCode: 409,
      errorCode: 'ERR_MEDIA_IN_USE',
    });

    // Eliminar post libera referencia -> ahora sí se puede eliminar el archivo
    await feed.deletePost(post.postId, userA);
    const delMedia = await media.deleteMedia(reservedId, userA);
    expect(delMedia.deleted).toBe(true);

    // 2. Marketplace: publicar, editar por propietario, rechazar ajeno
    const item = await mp.createItem({
      sellerId: userA,
      title: 'Libro de Estructuras de Datos',
      description: 'Buen estado, entrega dentro del campus universitario.',
      category: 'Libros / Copias',
      condition: 'like_new',
      is_barter: false,
      price_cents: 3500,
      currency: 'PEN',
      delivery_location: 'Pabellón W',
      media_ids: [],
    });
    await expect(mp.updateItem(item.id, userB, { status: 'sold' })).rejects.toMatchObject({
      statusCode: 403,
      errorCode: 'ERR_MARKETPLACE_FORBIDDEN',
    });
    const sold = await mp.updateItem(item.id, userA, { status: 'sold' });
    expect(sold.status).toBe('sold');

    // 3. Wiki-Files: subir PDF (+2 cr), descarga idempotente por B (-1 cr una sola vez), 402 para C (0 cr)
    const wikiMedia = new MediaService(new MediaRepository(), storage);
    const wRes = await wikiMedia.reserveUpload({
      ownerId: userA,
      purpose: 'wiki_document',
      originalFilename: 'examen.pdf',
      declaredSizeBytes: 32,
    });
    await wikiMedia.uploadAndFinalize({
      mediaId: wRes.id,
      ownerId: userA,
      buffer: Buffer.from('%PDF-1.7\nExamen UNSCH\n'),
    });
    const published = await wiki.createFile({
      ownerId: userA,
      media_object_id: wRes.id,
      title: 'Examen Parcial Sistemas',
      description: 'Solucionario oficial',
      course_name: 'Algoritmos',
      school_id: 20,
      academic_cycle: 4,
      material_type: 'examen',
      credit_cost: 1,
    });
    expect(published.credits_awarded).toBe(2);
    expect(published.credits_balance).toBe(7);

    const dl1 = await wiki.downloadFile(published.id, userB, 'dl-idem-real');
    const dl2 = await wiki.downloadFile(published.id, userB, 'dl-idem-real');
    expect(dl1.credits_charged).toBe(1);
    expect(dl2.deduplicated).toBe(true);
    expect(dl2.credits_balance).toBe(4);

    await expect(wiki.downloadFile(published.id, userC, 'dl-c-1')).rejects.toMatchObject({
      statusCode: 402,
      errorCode: 'ERR_WIKI_INSUFFICIENT_CREDITS',
    });

    // 4. Carpooling: publicar viaje con 1 asiento, 2 pasajeros compiten, solo 1 confirmación sin sobreventa y cancelación restaura asiento
    const trip = await carpool.createTrip(userA, {
      origin_district: 'San Juan Bautista',
      destination: 'Pabellón W',
      departure_time: new Date(Date.now() + 3 * 3600_000).toISOString(),
      available_seats: 1,
      price_soles: 1.5,
      driver_alias: 'Ana Ruta',
    });
    await carpool.requestSeat(trip.route_id, userB);
    await carpool.requestSeat(trip.route_id, userC);

    const [c1, c2] = await Promise.allSettled([
      carpool.confirmSeat(trip.route_id, userA, userB),
      carpool.confirmSeat(trip.route_id, userA, userC),
    ]);
    const confirmed = [c1, c2].filter((r) => r.status === 'fulfilled');
    const rejected = [c1, c2].filter((r) => r.status === 'rejected');
    expect(confirmed).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const winnerId = c1.status === 'fulfilled' ? userB : userC;
    const cancelRes = await carpool.cancelPassengerBooking(trip.route_id, winnerId);
    expect(cancelRes.restored_seat).toBe(true);
    const detailAfter = await carpool.getTripDetail(trip.route_id, userA);
    expect(detailAfter.available_seats).toBe(1);
  });
});
