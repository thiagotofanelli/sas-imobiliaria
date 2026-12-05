import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import agencyRoutes from './src/routes/agency.ts';
import authRoutes from './src/routes/auth.ts';
import chargesRoutes from './src/routes/charges.ts';
import contractsRoutes from './src/routes/contracts.ts';
import dashboardRoutes from './src/routes/dashboard.ts';
import documentsRoutes from './src/routes/documents.ts';
import financialRoutes from './src/routes/financial.ts';
import negotiationsRoutes from './src/routes/negotiations.ts';
import notificationsRoutes from './src/routes/notifications.ts';
import peopleRoutes from './src/routes/people.ts';
import processesRoutes from './src/routes/processes.ts';
import propertiesRoutes from './src/routes/properties.ts';
import reportsRoutes from './src/routes/reports.ts';
import superadminRoutes from './src/routes/superadmin.ts';
import teamRoutes from './src/routes/team.ts';
import { startBillingScheduler } from './src/services/billingScheduler.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '15mb' }));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.use('/api', authRoutes);
app.use('/api', agencyRoutes);
app.use('/api', teamRoutes);
app.use('/api', dashboardRoutes);
app.use('/api', peopleRoutes);
app.use('/api', propertiesRoutes);
app.use('/api', negotiationsRoutes);
app.use('/api', contractsRoutes);
app.use('/api', processesRoutes);
app.use('/api', documentsRoutes);
app.use('/api', financialRoutes);
app.use('/api', chargesRoutes);
app.use('/api', notificationsRoutes);
app.use('/api', reportsRoutes);
app.use('/api', superadminRoutes);

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ImobCore ERP server running on http://0.0.0.0:${PORT}`);
    startBillingScheduler();
  });
}

startServer();
