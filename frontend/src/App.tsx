/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppConfigProvider } from './context/AppConfigContext';
import { RealtimeProvider } from './context/RealtimeContext';
import { Layout } from './components/Layout';
import { OverviewPage } from './pages/OverviewPage';
import { CallingPage } from './pages/CallingPage';
import { NetworkManagerPage } from './pages/NetworkManagerPage';
import { DevicesPage } from './pages/DevicesPage';
import { DataUsagePage } from './pages/DataUsagePage';
import { PrivateCloudPage } from './pages/PrivateCloudPage';
import { MessagingPage } from './pages/MessagingPage';
import { AutomationPage } from './pages/AutomationPage';
import { SecurityCenterPage } from './pages/SecurityCenterPage';
import { SettingsPage } from './pages/SettingsPage';
import { LoginAccountsPage } from './pages/LoginAccountsPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      staleTime: 10_000,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppConfigProvider>
        <RealtimeProvider>
          <BrowserRouter>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/" element={<OverviewPage />} />
                <Route path="/calling" element={<CallingPage />} />
                <Route path="/network" element={<NetworkManagerPage />} />
                <Route path="/devices" element={<DevicesPage />} />
                <Route path="/accounts" element={<LoginAccountsPage />} />
                <Route path="/data-usage" element={<DataUsagePage />} />
                <Route path="/private-cloud" element={<PrivateCloudPage />} />
                <Route path="/messaging" element={<MessagingPage />} />
                <Route path="/automation" element={<AutomationPage />} />
                <Route path="/security" element={<SecurityCenterPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </RealtimeProvider>
      </AppConfigProvider>
    </QueryClientProvider>
  );
}
