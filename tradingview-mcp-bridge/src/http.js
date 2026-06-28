/**
 * Express HTTP server that receives TradingView webhook alerts on port 8080.
 */

import express from 'express';
import { addAlert } from './store.js';

const PORT = process.env.TV_WEBHOOK_PORT ? Number(process.env.TV_WEBHOOK_PORT) : 8080;

export function startHttpServer() {
  const app = express();
  app.use(express.json());

  // Health check
  app.get('/health', (_req, res) => res.json({ ok: true }));

  // TradingView alert webhook
  app.post('/tradingview/webhook', (req, res) => {
    const body = req.body;
    console.error('[webhook] received payload:', JSON.stringify(body));

    try {
      const alert = addAlert(body);
      console.error(`[webhook] stored alert ${alert.id} — ${alert.symbol} @ ${alert.price}`);
      res.status(200).json({ ok: true, id: alert.id });
    } catch (err) {
      console.error('[webhook] validation error:', err.message);
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.listen(PORT, () => {
    console.error(`[http] TradingView webhook listening on http://localhost:${PORT}/tradingview/webhook`);
  });
}
