import { Router } from 'express';
import { CarpoolingController } from './carpooling.controller';
import { requireAuth, requireTermsAccepted } from '../../middlewares/auth.middleware';

const router = Router();
const controller = new CarpoolingController();

router.get('/', requireAuth, requireTermsAccepted, controller.getRoutes);

// 2. Solicitar un asiento en un viaje (UNSCH-502)
router.post('/:route_id/request', requireAuth, requireTermsAccepted, controller.requestSeat);

// 3. Confirmar la solicitud de asiento por parte del conductor (UNSCH-502)
router.patch('/:route_id/confirm', requireAuth, requireTermsAccepted, controller.confirmSeat);

export default router;
