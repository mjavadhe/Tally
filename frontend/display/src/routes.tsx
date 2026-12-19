// HiShot Tally — Display App Routes

import { Navigate, RouteObject } from 'react-router-dom';
import { DisplayLayout } from './components/DisplayLayout';
import { ResultsScreen } from './screens/ResultsScreen';
import { WaitingScreen } from './screens/WaitingScreen';
import { EntryScreen } from './screens/EntryScreen';

export const routes: RouteObject[] = [
  {
    path: '/display',
    element: <DisplayLayout />,
    children: [
      { index: true, element: <EntryScreen /> },
      { path: 'waiting/:electionSlug', element: <WaitingScreen /> },
      { path: 'results/:electionSlug', element: <ResultsScreen /> },
      { path: 'results/:electionSlug/:displayToken', element: <ResultsScreen /> },
    ],
  },
  {
    path: '*',
    element: <Navigate to="/display/" replace />,
  },
];