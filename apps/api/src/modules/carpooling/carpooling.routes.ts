import { Router } from 'express';
import { CarpoolingController } from './carpooling.controller';
import { requireAuth, requireTermsAccepted } from '../../middlewares/auth.middleware';

const router = Router();
const controller = new CarpoolingController();

router.get('/', requireAuth, requireTermsAccepted, controller.getRoutes);
router.post('/', requireAuth, requireTermsAccepted, controller.createTrip);
router.get('/my/trips', requireAuth, requireTermsAccepted, controller.getMyTrips);
router.get('/my/bookings', requireAuth, requireTermsAccepted, controller.getMyBookings);
router.get('/:route_id', requireAuth, requireTermsAccepted, controller.getTripDetail);

// Solicitud y gestión de reservas/viajes (UNSCH-502)
router.post('/:route_id/request', requireAuth, requireTermsAccepted, controller.requestSeat);
router.patch('/:route_id/confirm', requireAuth, requireTermsAccepted, controller.confirmSeat);
router.patch('/:route_id/reject', requireAuth, requireTermsAccepted, controller.rejectSeat);
router.patch('/:route_id/cancel-booking', requireAuth, requireTermsAccepted, controller.cancelBooking);
router.patch('/:route_id/cancel', requireAuth, requireTermsAccepted, controller.cancelTrip);
router.patch('/:route_id/complete', requireAuth, requireTermsAccepted, controller.completeTrip);

export default router;
