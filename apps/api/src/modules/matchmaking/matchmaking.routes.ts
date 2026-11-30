import { Router } from 'express';
import { MatchmakingController } from './matchmaking.controller';
import { requireAuth, requireTermsAccepted } from '../../middlewares/auth.middleware';

const router = Router();
const matchmakingController = new MatchmakingController();

// Todos los endpoints de Matchmaking exigen autenticación por token y aceptación de términos
router.post('/score', requireAuth, requireTermsAccepted, matchmakingController.calculateScore);
router.get('/profiles', requireAuth, requireTermsAccepted, matchmakingController.getDiscoverableProfiles);
router.post('/interact', requireAuth, requireTermsAccepted, matchmakingController.submitInteraction);

export default router;
