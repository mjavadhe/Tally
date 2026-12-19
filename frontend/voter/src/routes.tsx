// HiShot Tally — Voter App Routes

import { Navigate, RouteObject } from 'react-router-dom';
import { Layout } from './components/Layout';
import { ElectionLandingScreen } from './screens/ElectionLandingScreen';
import { LoginScreen } from './screens/LoginScreen';
import { OTPScreen } from './screens/OTPScreen';
import { DashboardScreen } from './screens/DashboardScreen';
import { CandidatesScreen } from './screens/CandidatesScreen';
import { ReviewScreen } from './screens/ReviewScreen';
import { SuccessScreen } from './screens/SuccessScreen';
import { StatusScreen } from './screens/StatusScreen';
import { ReceiptScreen } from './screens/ReceiptScreen';

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <ElectionLandingScreen />,
  },
  {
    path: '/:electionSlug',
    element: <Layout />,
    children: [
      { index: true, element: <DashboardScreen /> },
      { path: 'login', element: <LoginScreen /> },
      { path: 'otp', element: <OTPScreen /> },
      { path: 'candidates', element: <CandidatesScreen /> },
      { path: 'review', element: <ReviewScreen /> },
      { path: 'success', element: <SuccessScreen /> },
      { path: 'status', element: <StatusScreen /> },
      { path: 'receipt', element: <ReceiptScreen /> },
      { path: 'receipt/:code', element: <ReceiptScreen /> },
    ],
  },
  {
    path: '*',
    element: <Navigate to="/" replace />,
  },
];