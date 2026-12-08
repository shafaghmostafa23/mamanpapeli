import { Competition } from './pages/competition';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Shell } from './app';
import { Dashboard, Mentees, StudentPage, Students } from './pages/people';
import { Bank } from './pages/bank';
import { AppExperience, Team } from './pages/settings';
import { Announce } from './pages/notify';
import { Help } from './pages/help';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Shell pages={{ dash: Dashboard, mentees: Mentees, students: Students, student: StudentPage, comp: Competition, notify: Announce, bank: Bank, app: AppExperience, team: Team, help: Help }} />
  </React.StrictMode>,
);
