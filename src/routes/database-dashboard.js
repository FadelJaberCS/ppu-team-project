import { recentDataEvents } from '../services/data-events.js';
import { observedSchemas } from '../services/observed-schemas.js';
import { Router } from 'express';
import { databaseSnapshot } from '../services/database-dashboard.js';
export const databaseDashboard = Router();
databaseDashboard.get('/database-dashboard', async (_req, res, next) => {
  try { res.json(await databaseSnapshot()); } catch (error) { next(error); }
});
databaseDashboard.get('/database-schemas', async (_req, res, next) => {
  try { res.json({ schemas: await observedSchemas() }); } catch (error) { next(error); }
});

databaseDashboard.get('/database-events', async (_req, res, next) => { try { res.json({ events: await recentDataEvents() }); } catch (error) { next(error); } });
