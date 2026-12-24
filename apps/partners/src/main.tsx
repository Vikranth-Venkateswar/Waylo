import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ApiError } from './api';
import { App } from './App';
import { APP_NAME } from './ui';
import '@fontsource-variable/inter';
import '@fontsource-variable/outfit';
import './styles.css';
import { initTheme } from './theme';

document.title = `${APP_NAME} Partners`;
initTheme();

/** Any route answering "set up your business profile first" sends the partner back to onboarding. */
const onError = (e: unknown) => {
  if (e instanceof ApiError && e.code === 'partner_profile_required') void queryClient.invalidateQueries({ queryKey: ['/partner/me'] });
};

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 15_000 } },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename="/partners">
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
