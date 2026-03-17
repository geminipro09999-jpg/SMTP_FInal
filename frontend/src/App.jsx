import API_BASE from './api.js';
import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { GoogleOAuthProvider } from '@react-oauth/google';
import Sidebar from './components/Sidebar';
import Dashboard from './components/Dashboard';
import DataHub from './components/DataHub';
import Composer from './components/Composer';
import Config from './components/Config';
import InterviewDashboard from './components/InterviewDashboard';
import GoogleFormSetup from './components/GoogleFormSetup';
import SlotManagement from './components/SlotManagement';
import axios from 'axios';

// Ideally, this should be in a .env file, but hardcoded for the demo context.
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "627707512945-sq8t0vsvpdobo69jp5bcmhoeu3l11v7v.apps.googleusercontent.com";

function App() {
  const [data, setData] = useState([]);
  const [columns, setColumns] = useState([]);
  const [emailColumn, setEmailColumn] = useState('');
  const [emailTemplate, setEmailTemplate] = useState({ subject: '', body: '', attachments: [] });
  const [smtpConfig, setSmtpConfig] = useState({ host: 'smtp.gmail.com', port: '465', secure: true, user: '', pass: '' });

  // Keep track of the Google access token for API calls
  const [googleToken, setGoogleToken] = useState(null);
  // Keep track of which spreadsheet we are editing for the Sync back feature
  const [sheetDetails, setSheetDetails] = useState({ id: '', tab: '' });

  // Sync googleToken to backend for webhooks
  useEffect(() => {
    if (googleToken) {
      axios.post(`${API_BASE}/api/settings/google-token`, { token: googleToken }).catch(console.error);
    }
  }, [googleToken]);

  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <Router>
        <div className="flex h-screen bg-dark-950 text-slate-200 overflow-hidden font-sans">
          <Sidebar />
          <main className="flex-1 flex flex-col h-full bg-dark-900 border-l border-white/5 shadow-2xl relative z-0">
            <Routes>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={
                <Dashboard
                  data={data} emailColumn={emailColumn}
                  emailTemplate={emailTemplate} smtpConfig={smtpConfig}
                  columns={columns}
                  googleToken={googleToken}
                  sheetDetails={sheetDetails}
                />
              } />
              <Route path="/data-hub" element={
                <DataHub
                  data={data} setData={setData}
                  columns={columns} setColumns={setColumns}
                  emailColumn={emailColumn} setEmailColumn={setEmailColumn}
                  googleToken={googleToken} setGoogleToken={setGoogleToken}
                  setSheetDetails={setSheetDetails}
                />
              } />
              <Route path="/composer" element={
                <Composer
                  data={data} columns={columns} emailColumn={emailColumn}
                  emailTemplate={emailTemplate} setEmailTemplate={setEmailTemplate}
                  googleToken={googleToken}
                />
              } />
              <Route path="/config" element={
                <Config smtpConfig={smtpConfig} setSmtpConfig={setSmtpConfig} />
              } />
              <Route path="/interview-dashboard" element={<InterviewDashboard />} />
              <Route path="/form-setup" element={<GoogleFormSetup googleToken={googleToken} columns={columns} />} />
              <Route path="/slot-management" element={<SlotManagement googleToken={googleToken} />} />
            </Routes>
          </main>
        </div>
      </Router>
    </GoogleOAuthProvider>
  );
}

export default App;
