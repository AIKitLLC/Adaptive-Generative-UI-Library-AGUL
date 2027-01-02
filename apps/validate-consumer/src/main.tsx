import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { AGULRenderer } from '@aikitstudio/agul-react';
import { InfoCard, readInfoCard } from '@aikitstudio/agul-react/primitives';
import petstore from './petstore.json';

const welcomeCard = readInfoCard({
  title: 'Petstore Admin',
  items: [{ title: 'Ready', body: 'Open /admin to inspect generated views.' }],
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route
          path="/"
          element={
            <>
              <Link to="/admin">Open admin</Link>
              <InfoCard card={welcomeCard} />
            </>
          }
        />
        <Route
          path="/admin/*"
          element={<AGULRenderer spec={petstore} baseUrl="https://petstore.swagger.io/v2" />}
        />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
