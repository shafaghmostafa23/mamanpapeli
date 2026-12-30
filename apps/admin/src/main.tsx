import React, { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { Shell } from './app';

const Competition = lazy(() => import('./pages/competition').then((m) => ({ default: m.Competition })));
const Dashboard = lazy(() => import('./pages/people').then((m) => ({ default: m.Dashboard })));
const Mentees = lazy(() => import('./pages/people').then((m) => ({ default: m.Mentees })));
const StudentPage = lazy(() => import('./pages/people').then((m) => ({ default: m.StudentPage })));
const Students = lazy(() => import('./pages/people').then((m) => ({ default: m.Students })));
const Bank = lazy(() => import('./pages/bank').then((m) => ({ default: m.Bank })));
const AppExperience = lazy(() => import('./pages/settings').then((m) => ({ default: m.AppExperience })));
const Team = lazy(() => import('./pages/settings').then((m) => ({ default: m.Team })));
const Announce = lazy(() => import('./pages/notify').then((m) => ({ default: m.Announce })));
const System = lazy(()=>import('./pages/system'));
const Help = lazy(() => import('./pages/help').then((m) => ({ default: m.Help })));

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Suspense fallback={<div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', color: '#6E5F6F' }}>در حال بارگذاری…</div>}>
      <Shell pages={{ dash: Dashboard, mentees: Mentees, students: Students, student: StudentPage, comp: Competition, notify: Announce, bank: Bank, app: AppExperience, team: Team, system:System, help: Help }} />
    </Suspense>
  </React.StrictMode>,
);
