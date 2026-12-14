import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import Stock from '../src/components/StockQuotePanel';
import Training from '../src/components/TrainingIndicatorChart';

const root = createRoot(document.getElementById('root'));
const client = new QueryClient();
const bars = Array.from({ length: 1000 }, (_, i) => ({
  bar_index: i,
  open: 10,
  high: 11,
  low: 9,
  close: 10 + Math.sin(i / 10),
  volume: 100,
  amount: 1000,
  partial: i === 999,
  tradable: true,
}));
export function mount(stage) {
  root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        {stage === 'stock' ? (
          <div id="stock">
            <Stock code="000001" />
          </div>
        ) : (
          <Training bars={stage === 'replay' ? bars.slice(0, -1) : bars} height={300} sessionId={stage} />
        )}
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
