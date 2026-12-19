// HiShot Tally — Admin App Routes

import { Navigate, RouteObject } from 'react-router-dom';
import { AdminLayout } from './components/AdminLayout';
import { DashboardScreen } from './screens/DashboardScreen';
import { ElectionsScreen } from './screens/ElectionsScreen';
import { VotersScreen } from './screens/VotersScreen';
import { CandidatesScreen } from './screens/CandidatesScreen';
import { ExportsScreen } from './screens/ExportsScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { LoginScreen } from './screens/LoginScreen';
import { ElectionWizardScreen } from './screens/ElectionWizardScreen';

export const routes: RouteObject[] = [
  {
    path: '/admin/login',
    element: <LoginScreen />,
  },
  {
    path: '/admin',
    element: <AdminLayout />,
    children: [
      { index: true, element: <DashboardScreen /> },
      { path: 'elections', element: <ElectionsScreen /> },
      { path: 'elections/new', element: <ElectionWizardScreen /> },
      { path: 'elections/:id', element: <ElectionWizardScreen /> },
      { path: 'voters', element: <VotersScreen /> },
      { path: 'candidates', element: <CandidatesScreen /> },
      { path: 'exports', element: <ExportsScreen /> },
      { path: 'settings', element: <SettingsScreen /> },
    ],
  },
  {
    path: '*',
    element: <Navigate to="/admin" replace />,
  },
];