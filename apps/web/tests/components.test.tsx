/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mockPush = jest.fn();
let mockPathname = '/';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

jest.mock('../app/lib/api', () => ({
  api: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
}));

import { api } from '../app/lib/api';
import LoginPage from '../app/(auth)/login/page';
import { RouteGuard } from '../components/ui/RouteGuard';
import { TermsAgreementModal } from '../components/ui/TermsAgreementModal';
import { CampusRadar } from '../components/ui/CampusRadar';
import { PrototypeNotice } from '../components/ui/PrototypeNotice';
import DashboardPage from '../app/(dashboard)/page';

const mockApi = api as unknown as {
  get: jest.Mock;
  post: jest.Mock;
  patch: jest.Mock;
};

describe('Frontend Component Tests (React Testing Library)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockPathname = '/';
  });

  describe('LoginPage', () => {
    it('valida dominio @unsch.edu.pe antes de enviar y redirige al guardar sesión válida', async () => {
      render(<LoginPage />);

      const emailInput = screen.getByPlaceholderText('ejemplo@unsch.edu.pe');
      const passwordInput = screen.getByPlaceholderText('••••••••');
      const submitBtn = screen.getByRole('button', { name: /Ingresar al Portal/i });

      fireEvent.change(emailInput, { target: { value: 'usuario@gmail.com' } });
      fireEvent.change(passwordInput, { target: { value: 'ClaveSegura1!' } });
      fireEvent.submit(submitBtn.closest('form')!);

      expect(
        await screen.findByText(/El correo electrónico debe pertenecer al dominio institucional/i)
      ).toBeInTheDocument();
      expect(mockApi.post).not.toHaveBeenCalled();

      mockApi.post.mockResolvedValueOnce({
        data: {
          access_token: 'jwt.login.ok',
          user: {
            id: 'u-1',
            full_name: 'Estrella Quispe',
            email: 'estrella@unsch.edu.pe',
            role: 'student',
            has_accepted_terms: true,
          },
        },
      });

      fireEvent.change(emailInput, { target: { value: 'estrella@unsch.edu.pe' } });
      fireEvent.submit(submitBtn.closest('form')!);

      await waitFor(() => {
        expect(mockApi.post).toHaveBeenCalledWith('/auth/login', {
          email: 'estrella@unsch.edu.pe',
          password: 'ClaveSegura1!',
        });
        expect(localStorage.getItem('token')).toBe('jwt.login.ok');
        expect(mockPush).toHaveBeenCalledWith('/');
      });
    });
  });

  describe('RouteGuard & TermsAgreementModal', () => {
    it('bloquea rutas protegidas si has_accepted_terms=false y guarda el nuevo token al aceptar', async () => {
      localStorage.setItem('token', 'old.preterms.jwt');
      localStorage.setItem(
        'user',
        JSON.stringify({ id: 'u-2', email: 'ana@unsch.edu.pe', has_accepted_terms: false })
      );

      mockApi.patch.mockResolvedValueOnce({
        data: { success: true, access_token: 'new.accepted.jwt' },
      });

      render(
        <RouteGuard>
          <div>Contenido Protegido</div>
        </RouteGuard>
      );

      const acceptBtn = await screen.findByRole('button', {
        name: /Acepto los Términos y Condiciones de la Comunidad/i,
      });
      expect(acceptBtn).toBeInTheDocument();

      fireEvent.click(acceptBtn);

      await waitFor(() => {
        expect(mockApi.patch).toHaveBeenCalledWith('/users/accept-terms');
        expect(localStorage.getItem('token')).toBe('new.accepted.jwt');
        expect(JSON.parse(localStorage.getItem('user')!).has_accepted_terms).toBe(true);
      });
    });

    it('TermsAgreementModal muestra error claro si PATCH /users/accept-terms falla', async () => {
      mockApi.patch.mockRejectedValueOnce({
        response: { data: { message: 'Sesión inválida' } },
      });

      render(<TermsAgreementModal onAcceptSuccess={jest.fn()} />);
      fireEvent.click(
        screen.getByRole('button', { name: /Acepto los Términos y Condiciones/i })
      );

      expect(await screen.findByText(/Sesión inválida/i)).toBeInTheDocument();
    });
  });

  describe('CampusRadar', () => {
    it('carga /radar/status y envía un reporte al pulsar una opción del Comedor', async () => {
      mockApi.get.mockResolvedValueOnce({
        data: {
          comedor: { status: 'medium_queue', is_definite: true },
          rectorado: { status: 'empty_window', is_definite: true },
          biblioteca: {
            floor_1: { occupancy: 25, is_definite: true },
            floor_2: { occupancy: 50, is_definite: false },
            floor_3: { occupancy: 'indefinido', is_definite: false },
            floor_4: { occupancy: 'indefinido', is_definite: false },
          },
          campus_alert: { status: 'indefinido', is_definite: false },
        },
      });
      mockApi.post.mockResolvedValueOnce({
        data: { updated: true, current_status: 'fluid', message: 'Estado actualizado' },
      });

      render(<CampusRadar />);

      expect(await screen.findByText('Comedor Universitario')).toBeInTheDocument();
      const fluidoBtn = screen.getAllByRole('button', { name: 'Fluido' })[0];
      fireEvent.click(fluidoBtn);

      await waitFor(() => {
        expect(mockApi.post).toHaveBeenCalledWith('/radar/report', {
          node: 'comedor',
          status: 'fluid',
        });
      });
    });
  });

  describe('DashboardPage (Feed)', () => {
    it('consulta /feed y renderiza las publicaciones recibidas', async () => {
      mockApi.get.mockImplementation((url: string) => {
        if (url === '/feed') {
          return Promise.resolve({
            data: {
              data: [
                {
                  id: 'post-1',
                  user_id: 'u-1',
                  faculty_id: 5,
                  professional_school_id: 20,
                  content: 'Seminario abierto de Ingeniería de Software',
                  is_visible: true,
                  created_at: '2026-11-29T12:00:00Z',
                  author_name: 'Estrella Quispe',
                  author_role: 'student',
                },
              ],
            },
          });
        }
        if (url === '/catalogs') {
          return Promise.resolve({
            data: { data: { faculties: [], schools: [], pavilions: [] } },
          });
        }
        if (url === '/radar/status') {
          return Promise.resolve({
            data: {
              comedor: { status: 'indefinido', is_definite: false },
              rectorado: { status: 'indefinido', is_definite: false },
              biblioteca: {
                floor_1: { occupancy: 'indefinido', is_definite: false },
                floor_2: { occupancy: 'indefinido', is_definite: false },
                floor_3: { occupancy: 'indefinido', is_definite: false },
                floor_4: { occupancy: 'indefinido', is_definite: false },
              },
              campus_alert: { status: 'indefinido', is_definite: false },
            },
          });
        }
        return Promise.resolve({ data: {} });
      });

      render(<DashboardPage />);
      expect(
        await screen.findByText('Seminario abierto de Ingeniería de Software')
      ).toBeInTheDocument();
      // El Feed ya no es Demo UI: cuenta con publicación de imágenes, reacciones y comentarios persistentes
      expect(screen.queryByText('Demo UI')).not.toBeInTheDocument();
      expect(screen.getByText(/Imágenes \(0\/4\)/i)).toBeInTheDocument();
      // El panel derecho (Campus Radar y Accesos Directos) permanece fijo en escritorio
      const rightRail = screen.getByRole('complementary', { name: /Campus Radar y Accesos Directos/i });
      expect(rightRail.className).toContain('lg:sticky');

      mockApi.post.mockResolvedValueOnce({
        data: { success: true, data: { liked: true, likes_count: 1 } },
      });
      fireEvent.click(screen.getByRole('button', { name: /Me gusta/i }));
      await waitFor(() => {
        expect(mockApi.post).toHaveBeenCalledWith('/feed/post-1/reactions');
      });
    });
  });

  describe('PrototypeNotice', () => {
    it('muestra aviso explícito de alcance local para módulos prototipo', () => {
      render(
        <PrototypeNotice
          badge="Prototipo local"
          message="Los datos se conservan en localStorage."
        />
      );
      expect(screen.getByRole('status')).toHaveTextContent('Prototipo local');
      expect(screen.getByRole('status')).toHaveTextContent('localStorage');
    });
  });
});
