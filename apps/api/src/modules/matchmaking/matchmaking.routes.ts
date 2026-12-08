import { Router } from 'express';
import { MatchmakingController } from './matchmaking.controller';
import { requireAuth, requireTermsAccepted } from '../../middlewares/auth.middleware';

const router = Router();
const matchmakingController = new MatchmakingController();

// Todos los endpoints de Matchmaking exigen autenticación por token y aceptación de términos
router.post('/score', requireAuth, requireTermsAccepted, matchmakingController.calculateScore);
router.get('/skills', requireAuth, requireTermsAccepted, matchmakingController.listSkills);
router.post('/skills', requireAuth, requireTermsAccepted, matchmakingController.addSkill);
router.get('/profile/me', requireAuth, requireTermsAccepted, matchmakingController.getOwnProfile);
router.put('/profile/me', requireAuth, requireTermsAccepted, matchmakingController.upsertOwnProfile);
router.patch('/profile/me/status', requireAuth, requireTermsAccepted, matchmakingController.updateOwnProfileStatus);
router.get('/profiles', requireAuth, requireTermsAccepted, matchmakingController.getDiscoverableProfiles);
router.post('/interact', requireAuth, requireTermsAccepted, matchmakingController.submitInteraction);
router.get('/matches', requireAuth, requireTermsAccepted, matchmakingController.listMatches);
router.delete('/matches/:match_id', requireAuth, requireTermsAccepted, matchmakingController.unmatch);
router.post('/matches/:match_id/block', requireAuth, requireTermsAccepted, matchmakingController.blockMatch);

export default router;
