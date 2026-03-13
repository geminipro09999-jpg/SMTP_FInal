const express = require('express');
const cors = require('cors');
const nodemailer = require('nodemailer');
const dotenv = require('dotenv');
const localtunnel = require('localtunnel');
const fs = require('fs');
const path = require('path');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

process.on('uncaughtException', err => {
  console.error('CRITICAL UNCAUGHT EXCEPTION:', err);
});
process.on('unhandledRejection', err => {
  console.error('CRITICAL UNHANDLED REJECTION:', err);
});

app.use(cors());
app.use(express.json({ limit: '50mb' }));

// In-memory store for campaign tracking 
// (In a real app, this would be SQLite or synced straight back to Google Sheets)
let campaignState = {
  active: false,
  tunnelUrl: null,
  tunnelInstance: null,
  results: [] // Array of { id, email, status, timestamps }
};

let webhookState = {
  active: false,
  tunnelUrl: null,
  tunnelInstance: null
};

let formConfig = {
  formId: '',
  responseSheetId: '',
  responseSheetTab: '',
  mapping: {
    candidateName: '',
    email: '',
    phone: '',
    slot: ''
  },
  questions: {} // e.g. "qId": { enabled: true, title: "Time", choices: { "9AM": { limit: 5, current: 0 } } }
};
let globalSmtpConfig = null;
let globalGoogleToken = null;
let recentRegistrations = []; // In-memory log of recent form submissions

const CONFIG_PATH = path.join(__dirname, 'config.json');

function loadConfig() {
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      const data = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      if (data.formConfig) formConfig = data.formConfig;
      if (data.globalSmtpConfig) globalSmtpConfig = data.globalSmtpConfig;
      if (data.globalGoogleToken) globalGoogleToken = data.globalGoogleToken;
      console.log("Loaded configuration from config.json. FormId:", formConfig.formId || "none");
    } catch (e) {
      console.error("Failed to load config.json:", e);
    }
  }
}

function saveConfig() {
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ formConfig, globalSmtpConfig, globalGoogleToken }, null, 2));
    console.log("Configuration saved to config.json");
  } catch (e) {
    console.error("Failed to save config.json:", e);
  }
}

loadConfig();

// ==========================================
// 0. INTERVIEW SYSTEM ENDPOINTS
// ==========================================

// In-memory slot store for SlotManagement feature
let slotsStore = [];

app.get('/api/slots', (req, res) => {
  res.json(slotsStore);
});

app.post('/api/slots', (req, res) => {
  const { name, date, duration, maxCapacity } = req.body;
  if (!name || !date) return res.status(400).json({ error: 'Name and date are required.' });
  const slot = {
    id: `slot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    date,
    duration: duration || 30,
    maxCapacity: maxCapacity || 5,
    currentRegistrations: 0
  };
  slotsStore.push(slot);
  res.json(slot);
});

app.delete('/api/slots/:id', (req, res) => {
  const { id } = req.params;
  const before = slotsStore.length;
  slotsStore = slotsStore.filter(s => s.id !== id);
  if (slotsStore.length === before) return res.status(404).json({ error: 'Slot not found.' });
  res.json({ success: true });
});

// Returns all choice values from enabled questions (used by SlotManagement import)
app.get('/api/forms/choices', (req, res) => {
  const choices = [];
  for (const qId in formConfig.questions) {
    const q = formConfig.questions[qId];
    if (q.enabled && q.choices) {
      choices.push(...Object.keys(q.choices));
    }
  }
  res.json({ choices });
});

app.get('/api/form-config', (req, res) => res.json(formConfig));
app.post('/api/form-config', (req, res) => {
  console.log("[Setup] Received formConfig update:", JSON.stringify(req.body, null, 2));
  formConfig = { ...formConfig, ...req.body };
  saveConfig();
  res.json(formConfig);
});

app.get('/api/stats', (req, res) => {
  let totalSlots = 0;
  let remainingCapacity = 0;
  let totalRegistrations = 0;

  for (const qId in formConfig.questions) {
    const q = formConfig.questions[qId];
    if (q.enabled && q.choices) {
      for (const choiceValue in q.choices) {
        const choice = q.choices[choiceValue];
        totalSlots++;
        totalRegistrations += choice.current;
        remainingCapacity += Math.max(0, choice.limit - choice.current);
      }
    }
  }

  res.json({ totalSlots, remainingCapacity, totalRegistrations });
});

app.post('/api/settings/smtp', (req, res) => {
  globalSmtpConfig = req.body;
  saveConfig();
  res.json({ success: true });
});

app.post('/api/settings/google-token', (req, res) => {
  globalGoogleToken = req.body.token;
  console.log("[Setup] Received Google OAuth Token (First 10 chars):", globalGoogleToken ? globalGoogleToken.substring(0, 10) + "..." : "null");
  saveConfig();
  res.json({ success: true });
});

app.post('/api/webhook/submit', async (req, res) => {
  const timestamp = new Date().toISOString();
  console.log(`[Webhook] ${timestamp} Received payload:`, JSON.stringify(req.body));
  console.log(`[Webhook] Form field keys received:`, Object.keys(req.body).join(', '));
  const payload = req.body;

  // --- Case-insensitive field matching helper ---
  const findPayloadValue = (fieldName) => {
    if (!fieldName) return null;
    // Exact match first
    if (payload[fieldName] !== undefined) return payload[fieldName];
    // Case-insensitive fallback
    const lowerField = fieldName.toLowerCase();
    const key = Object.keys(payload).find(k => k.toLowerCase() === lowerField
      || k.toLowerCase().includes(lowerField)
      || lowerField.includes(k.toLowerCase()));
    return key ? payload[key] : null;
  };

  const name = findPayloadValue(formConfig.mapping.candidateName) || 'Candidate';
  const email = findPayloadValue(formConfig.mapping.email);
  const phone = findPayloadValue(formConfig.mapping.phone) || '';
  const slotName = findPayloadValue(formConfig.mapping.slot) || 'Your Slot';

  console.log(`[Webhook] Mapped fields -> Name: "${name}", Email: "${email}", Slot: "${slotName}"`);

  // === STEP 1: Process Choice Eliminator ===
  if (!formConfig.mapping || !formConfig.questions) {
    console.error("[Webhook] ERROR: formConfig.mapping or formConfig.questions is missing.");
    return res.status(200).json({ success: true, warning: "Missing config" });
  }

  for (const [key, answer] of Object.entries(payload)) {
    const answersList = Array.isArray(answer) ? answer : [answer];
    const matchingQIds = Object.keys(formConfig.questions || {}).filter(id => formConfig.questions[id].title === key);

    for (const qId of matchingQIds) {
      const q = formConfig.questions[qId];
      if (q.enabled && q.choices) {
        for (const ans of answersList) {
          if (q.choices[ans]) {
            q.choices[ans].current = (q.choices[ans].current || 0) + 1;

            if (q.choices[ans].current >= q.choices[ans].limit) {
              console.log(`[CHOICE ELIMINATOR] '${ans}' for '${key}' (ID: ${qId}) is FULL (${q.choices[ans].current}/${q.choices[ans].limit}).`);
              if (globalGoogleToken && formConfig.formId) {
                try {
                  const availableOptions = [];
                  for (const [cName, cData] of Object.entries(q.choices)) {
                    if (cData.current < cData.limit) availableOptions.push({ value: cName });
                  }
                  if (availableOptions.length === 0) availableOptions.push({ value: 'All slots are fully booked' });

                  // Fetch form to get item's location index (required by Forms API batchUpdate)
                  let itemIndex = 0;
                  try {
                    const formRes = await fetch(`https://forms.googleapis.com/v1/forms/${formConfig.formId}`, {
                      headers: { 'Authorization': `Bearer ${globalGoogleToken}` }
                    });
                    const formData = await formRes.json();
                    if (formData.items) {
                      const idx = formData.items.findIndex(it => it.itemId === qId);
                      if (idx >= 0) itemIndex = idx;
                    }
                  } catch (fe) {
                    console.warn(`[CHOICE ELIMINATOR] Could not fetch item index, defaulting to 0`);
                  }

                  const body = {
                    requests: [{
                      updateItem: {
                        item: {
                          itemId: qId,
                          title: q.title,
                          questionItem: { question: { choiceQuestion: { type: q.type || 'RADIO', options: availableOptions } } }
                        },
                        location: { index: itemIndex },
                        updateMask: 'questionItem.question.choiceQuestion.options'
                      }
                    }]
                  };

                  const response = await fetch(`https://forms.googleapis.com/v1/forms/${formConfig.formId}:batchUpdate`, {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${globalGoogleToken}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify(body)
                  });

                  if (response.ok) {
                    console.log(`[CHOICE ELIMINATOR] Successfully eliminated '${ans}' from form (question ID: ${qId}).`);
                  } else {
                    const formJson = await response.json();
                    if (response.status === 401 || response.status === 403) {
                      console.error(`[CHOICE ELIMINATOR] PERMISSION ERROR: Please re-login in the Data Hub tab to grant forms.body access.`);
                    } else {
                      console.error(`[CHOICE ELIMINATOR] Form API error for ID ${qId}:`, JSON.stringify(formJson, null, 2));
                    }
                  }
                } catch (e) {
                  console.error(`[CHOICE ELIMINATOR] Network error for ID ${qId}:`, e.message);
                }
              } else if (!globalGoogleToken) {
                console.warn(`[CHOICE ELIMINATOR] No Google token available. Please login in Data Hub to enable form updates.`);
              }
            }
          }
        }
      }
    }
  }

  // Save updated counts to config.json
  saveConfig();

  // === STEP 2: Log registration in memory (for real-time dashboard) ===
  const registration = { timestamp, name, email, phone, slot: slotName, raw: payload };
  recentRegistrations.unshift(registration); // newest first
  if (recentRegistrations.length > 100) recentRegistrations.pop(); // cap at 100

  // === STEP 3: Append response to Google Sheets (if configured) ===
  if (globalGoogleToken && formConfig.responseSheetId) {
    try {
      const sheetTab = formConfig.responseSheetTab || 'Sheet1';
      const range = encodeURIComponent(`${sheetTab}!A:Z`);
      const rowValues = [[new Date(timestamp).toLocaleString(), name, email, phone, slotName]];
      const sheetsRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${formConfig.responseSheetId}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${globalGoogleToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ values: rowValues })
        }
      );
      if (sheetsRes.ok) {
        console.log(`[Webhook] Response appended to Google Sheet (${formConfig.responseSheetId}).`);
      } else {
        const sheetsJson = await sheetsRes.json();
        console.error(`[Webhook] Failed to append to Google Sheet:`, JSON.stringify(sheetsJson));
      }
    } catch (e) {
      console.error(`[Webhook] Google Sheets append error:`, e.message);
    }
  }

  // === STEP 4: Send rich confirmation email ===
  if (email && globalSmtpConfig && globalSmtpConfig.host) {
    try {
      const transporter = nodemailer.createTransport({
        host: globalSmtpConfig.host,
        port: parseInt(globalSmtpConfig.port, 10),
        secure: globalSmtpConfig.secure,
        auth: { user: globalSmtpConfig.user, pass: globalSmtpConfig.pass }
      });
      const mailOptions = {
        from: `Interview Scheduling <${globalSmtpConfig.user}>`,
        to: email,
        subject: 'Interview Slot Confirmation',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 32px; border: 1px solid #e2e8f0; border-radius: 8px;">
            <h2 style="color: #1e293b;">&#127881; Congratulations, ${name}!</h2>
            <p style="color: #475569;">Your interview slot has been <strong>successfully reserved</strong>.</p>
            <div style="background: #f8fafc; border-left: 4px solid #6366f1; padding: 16px; border-radius: 4px; margin: 24px 0;">
              <p style="margin: 0; font-size: 18px; color: #1e293b; font-weight: bold;">&#128197; ${slotName}</p>
            </div>
            <div style="background: #fef3c7; border: 1px solid #f59e0b; padding: 16px; border-radius: 4px; margin: 24px 0;">
              <p style="margin: 0; color: #92400e;"><strong>&#9888;&#65039; Important Notice:</strong><br>
              This interview slot can only be selected once and cannot be changed.<br>
              Please be available at the scheduled time. Missing the interview call may result in cancellation.</p>
            </div>
            <p style="color: #64748b; font-size: 14px;">If you have any questions, please contact the organizer.</p>
          </div>
        `
      };
      await transporter.sendMail(mailOptions);
      console.log(`[Webhook] Confirmation email sent to ${email}`);
    } catch (err) {
      console.error(`[Webhook] Failed to send email to ${email}:`, err.message);
    }
  } else if (!email) {
    console.warn(`[Webhook] No email found in payload. Check column mapping (email field: "${formConfig.mapping.email}"). Received keys: ${Object.keys(payload).join(', ')}`);
  }

  res.status(200).json({ success: true });
});

// ==========================================
// 0.5 WEBHOOK MANAGEMENT ENDPOINTS
// ==========================================

app.get('/api/webhook/status', (req, res) => res.json(webhookState));

// Check if current token has forms.body permission
app.get('/api/auth/check', async (req, res) => {
  if (!globalGoogleToken) {
    return res.json({ authorized: false, reason: 'No Google token stored. Please connect your Google Account in Data Hub.' });
  }
  if (!formConfig.formId) {
    return res.json({ authorized: true, reason: 'Token available but no Form ID configured yet.' });
  }
  try {
    // Do a lightweight read of the form to test token validity
    const response = await fetch(`https://forms.googleapis.com/v1/forms/${formConfig.formId}`, {
      headers: { 'Authorization': `Bearer ${globalGoogleToken}` }
    });
    if (response.ok) {
      return res.json({ authorized: true, reason: 'Token is valid and has forms access.' });
    } else if (response.status === 401 || response.status === 403) {
      return res.json({ authorized: false, reason: 'Token expired or lacks permission. Please re-login in Data Hub.' });
    } else {
      return res.json({ authorized: false, reason: `Form API returned status ${response.status}.` });
    }
  } catch (e) {
    return res.json({ authorized: false, reason: `Auth check failed: ${e.message}` });
  }
});

// Return recent registrations for real-time dashboard
app.get('/api/registrations', (req, res) => {
  res.json({ registrations: recentRegistrations.slice(0, 20) });
});

app.post('/api/webhook/start', async (req, res) => {
  if (webhookState.active && webhookState.tunnelUrl) {
    return res.json({ success: true, url: webhookState.tunnelUrl });
  }

  try {
    console.log("Starting Persistent LocalTunnel for Webhooks...");
    // Use a persistent subdomain if possible, or just let localtunnel assign one
    const tunnel = await localtunnel({ port: PORT, subdomain: process.env.SUBDOMAIN });

    webhookState.tunnelInstance = tunnel;
    webhookState.tunnelUrl = tunnel.url;
    webhookState.active = true;

    console.log(`Webhook Tunnel live at: ${tunnel.url}`);

    tunnel.on('close', () => {
      console.log("Webhook Tunnel closed.");
      webhookState.active = false;
      webhookState.tunnelUrl = null;
      webhookState.tunnelInstance = null;
    });

    res.json({ success: true, url: tunnel.url });
  } catch (err) {
    console.error("Failed to start webhook tunnel:", err);
    res.status(500).json({ error: "Failed to establish secure tunnel for webhook.", details: err.message });
  }
});

app.post('/api/webhook/stop', (req, res) => {
  if (webhookState.tunnelInstance) {
    webhookState.tunnelInstance.close();
  }
  webhookState.active = false;
  webhookState.tunnelUrl = null;
  webhookState.tunnelInstance = null;
  res.json({ success: true });
});

// ==========================================
// 1. TRACKING ENDPOINTS (Public via Tunnel)
// ==========================================

// 1x1 Transparent GIF Base64
const pixelGif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

app.get('/track/open', (req, res) => {
  const { id } = req.query;
  if (id && campaignState.active) {
    const record = campaignState.results.find(r => r.id === id);
    // Only update if it hasn't been opened/replied/unsubbed yet
    if (record && record.status === 'Sent') {
      record.status = 'Opened';
      record.openedAt = new Date().toISOString();
      console.log(`[Tracking] Email Opened: ${record.email}`);
    }
  }

  // Always return the invisible image
  res.writeHead(200, {
    'Content-Type': 'image/gif',
    'Content-Length': pixelGif.length,
    'Cache-Control': 'no-store, no-cache, must-revalidate, private'
  });
  res.end(pixelGif);
});

app.get('/track/unsubscribe', (req, res) => {
  const { id } = req.query;
  if (id && campaignState.active) {
    const record = campaignState.results.find(r => r.id === id);
    if (record) {
      record.status = 'Unsubscribed';
      record.unsubAt = new Date().toISOString();
      console.log(`[Tracking] Unsubscribed: ${record.email}`);
    }
  }

  res.send(`
        <html>
            <body style="font-family: sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; background: #f8fafc; color: #334155;">
                <div style="text-align: center; padding: 2rem; background: white; border-radius: 8px; border: 1px solid #e2e8f0; box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1);">
                    <h2 style="margin-top:0;">You have been successfully unsubscribed.</h2>
                    <p style="margin-bottom:0; color:#64748b;">You will no longer receive emails from this campaign.</p>
                </div>
            </body>
        </html>
    `);
});

app.get('/api/forms/questions', async (req, res) => {
  const formId = req.query.formId || formConfig.formId;
  const token = req.query.token || globalGoogleToken;

  if (!token || !formId) {
    return res.status(400).json({ error: "Missing Google Token or Form ID." });
  }

  try {
    const response = await fetch(`https://forms.googleapis.com/v1/forms/${formId}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await response.json();

    if (!data.items) {
      return res.status(400).json({ error: "Could not read items from the Google Form. Access Denied or Invalid ID." });
    }

    const choiceQuestions = [];
    data.items.forEach(item => {
      if (item.questionItem && item.questionItem.question && item.questionItem.question.choiceQuestion) {
        choiceQuestions.push({
          id: item.itemId,
          title: item.title,
          choices: item.questionItem.question.choiceQuestion.options.map(o => o.value)
        });
      }
    });

    res.json({ questions: choiceQuestions });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch questions. Ensure Form API is enabled and Token is valid." });
  }
});

app.post('/api/forms/setup-webhook', async (req, res) => {
  const { formId, tunnelUrl } = req.body;
  if (!globalGoogleToken || !formId || !tunnelUrl) {
    return res.status(400).json({ error: "Missing Google Token, Form ID, or Tunnel URL." });
  }

  try {
    // 1. Create a standalone Apps Script Project
    // Note: Creating a bound script container directly via API is not natively supported without Drive API v3 tricks,
    // so we'll create a standalone script and tell the user it still works perfectly for UrlFetchApp.
    const createRes = await fetch('https://script.googleapis.com/v1/projects', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${globalGoogleToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ title: `Form Webhook - ${formId}` })
    });

    const projectData = await createRes.json();
    if (!projectData.scriptId) {
      console.error("Apps script creation failed:", projectData);
      return res.status(500).json({ error: "Failed to create Apps Script project.", details: projectData });
    }

    const scriptId = projectData.scriptId;

    // 2. Define the exact code we want to inject
    const scriptContent = `
function onFormSubmit(e) {
  if (!e || !e.response) {
    Logger.log("No event object found. This script must be run by a Form Submit trigger, not manually.");
    return;
  }

  var WEBHOOK_URL = "${tunnelUrl}";
  
  try {
    var formResponses = e.response.getItemResponses();
    var payload = {};
    
    for (var i = 0; i < formResponses.length; i++) {
        var itemResponse = formResponses[i];
        var question = itemResponse.getItem().getTitle();
        var answer = itemResponse.getResponse();
        
        // If the answer is an array (like checkboxes), keep it as an array
        payload[question] = answer;
    }
    
    var options = {
      'method' : 'post',
      'contentType': 'application/json',
      'payload' : JSON.stringify(payload)
    };
    
    var response = UrlFetchApp.fetch(WEBHOOK_URL, options);
    Logger.log("Webhook sent. Response code: " + response.getResponseCode());
  } catch (error) {
    Logger.log("Error sending webhook: " + error.toString());
  }
}
`;

    // 3. Update the content of the project
    const updateRes = await fetch(`https://script.googleapis.com/v1/projects/${scriptId}/content`, {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${globalGoogleToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        files: [
          {
            name: "Code",
            type: "SERVER_JS",
            source: scriptContent
          },
          {
            name: "appsscript",
            type: "JSON",
            source: "{\"timeZone\": \"America/New_York\",\"runtimeVersion\": \"V8\",\"dependencies\": {},\"exceptionLogging\": \"STACKDRIVER\"}"
          }
        ]
      })
    });

    const updateData = await updateRes.json();

    // Return the direct deep link to the newly created and populated script!
    res.json({
      success: true,
      scriptId: scriptId,
      scriptUrl: `https://script.google.com/d/${scriptId}/edit`
    });

  } catch (err) {
    console.error("Script API Error:", err);
    res.status(500).json({ error: "Failed to automate script setup.", details: err.message });
  }
});

// ==========================================
// 2. DASHBOARD ENDPOINTS (Local Frontend)
// ==========================================

// Poll this to get live updates on sends, opens, and unsubs
app.get('/campaign/status', (req, res) => {
  res.json({
    active: campaignState.active,
    tunnelUrl: campaignState.tunnelUrl,
    results: campaignState.results
  });
});

app.get('/api/campaign/check-bounces', async (req, res) => {
  if (!globalGoogleToken) return res.status(401).json({ error: "No Google OAuth Token available." });
  if (!campaignState.active) return res.status(400).json({ error: "No active campaign." });

  try {
    const q = encodeURIComponent(`from:mailer-daemon "Delivery Status Notification (Failure)" newer_than:1d`);
    const searchRes = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${q}`, {
      headers: { 'Authorization': `Bearer ${globalGoogleToken}` }
    });
    const searchData = await searchRes.json();
    const messages = searchData.messages || [];

    let bounceCount = 0;
    for (const msg of messages) {
      const msgRes = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}?format=full`, {
        headers: { 'Authorization': `Bearer ${globalGoogleToken}` }
      });
      const msgData = await msgRes.json();
      let bodyText = msgData.snippet || "";

      if (msgData.payload && msgData.payload.parts) {
        const stringifyParts = (parts) => {
          let text = "";
          for (const p of parts) {
            if (p.parts) text += stringifyParts(p.parts);
            if ((p.mimeType === 'text/html' || p.mimeType === 'text/plain') && p.body && p.body.data) {
              text += " " + Buffer.from(p.body.data, 'base64').toString('utf8');
            }
          }
          return text;
        }
        bodyText += stringifyParts(msgData.payload.parts);
      }

      const match = bodyText.match(/([a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9._-]+)/g);
      if (match) {
        const foundEmails = match.map(e => e.toLowerCase());
        for (const e of foundEmails) {
          const record = campaignState.results.find(r => r.email.toLowerCase() === e);
          if (record && record.status !== 'Bounced') {
            record.status = 'Bounced';
            bounceCount++;
          }
        }
      }
    }
    res.json({ success: true, bounceCount, results: campaignState.results });
  } catch (err) {
    console.error("Bounce Check Error:", err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/campaign/check-replies', async (req, res) => {
  if (!globalGoogleToken) return res.status(401).json({ error: "No Google OAuth Token available." });
  if (!campaignState.active) return res.status(400).json({ error: "No active campaign." });

  try {
    const q = encodeURIComponent(`to:me newer_than:1d`);
    const searchRes = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${q}`, {
      headers: { 'Authorization': `Bearer ${globalGoogleToken}` }
    });
    const searchData = await searchRes.json();
    const messages = searchData.messages || [];

    let replyCount = 0;
    for (const msg of messages) {
      const msgRes = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}?format=metadata&metadataHeaders=From`, {
        headers: { 'Authorization': `Bearer ${globalGoogleToken}` }
      });
      const msgData = await msgRes.json();

      if (msgData.payload && msgData.payload.headers) {
        const fromHeader = msgData.payload.headers.find(h => h.name.toLowerCase() === 'from');
        if (fromHeader) {
          const match = fromHeader.value.match(/([a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9._-]+)/);
          if (match) {
            const senderEmail = match[0].toLowerCase();
            const record = campaignState.results.find(r => r.email.toLowerCase() === senderEmail);
            if (record && record.status !== 'Replied' && record.status !== 'Unsubscribed') {
              record.status = 'Replied';
              record.repliedAt = new Date().toISOString();
              replyCount++;
            }
          }
        }
      }
    }
    res.json({ success: true, replyCount, results: campaignState.results });
  } catch (err) {
    console.error("Reply Check Error:", err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/test-connection', async (req, res) => {
  const { host, port, secure, user, pass } = req.body;
  try {
    const transporter = nodemailer.createTransport({
      host: host,
      port: parseInt(port, 10),
      secure: secure !== undefined ? secure : (parseInt(port, 10) === 465),
      auth: { user, pass },
    });
    await transporter.verify();
    res.status(200).json({ success: true, message: 'SMTP connection successful' });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Replaces simple loop with Tracking injections
app.post('/send-campaign', async (req, res) => {
  const { host, port, secure, user, pass, emails, config } = req.body;

  try {
    // 1. Establish Tunnel if tracking needed
    if (config.trackOpens || config.includeUnsubscribe) {
      if (campaignState.tunnelInstance) campaignState.tunnelInstance.close();

      console.log("Starting LocalTunnel for tracking...");
      const tunnel = await localtunnel({ port: PORT, subdomain: process.env.SUBDOMAIN });
      campaignState.tunnelInstance = tunnel;
      campaignState.tunnelUrl = tunnel.url;
      console.log(`Tunnel live at: ${tunnel.url}`);

      tunnel.on('close', () => {
        console.log("Tunnel closed.");
      });
    }

    // 2. Setup Transporter
    const transporter = nodemailer.createTransport({
      host: host,
      port: parseInt(port, 10),
      secure: secure !== undefined ? secure : (parseInt(port, 10) === 465),
      auth: { user, pass },
    });

    // 3. Initialize Campaign State
    campaignState.active = true;
    campaignState.results = emails.map((e, index) => ({
      id: `idx-${Date.now()}-${index}`, // Simple unique ID
      email: e.to,
      status: 'Pending',
      error: null
    }));

    // Send response immediately so frontend doesn't timeout
    res.status(200).json({ success: true, message: "Campaign Dispatched. Polling for status..." });

    // 4. Background Batch Sending Process
    // Wrapped in its own try-catch: if this crashes AFTER the response is sent,
    // all remaining Pending emails are marked Failed so the frontend poller sees them.
    const sendDelayMs = (config.sendDelaySeconds || 0) * 1000;
    try {
      for (let i = 0; i < emails.length; i++) {
        const emailData = emails[i];
        const record = campaignState.results[i];

        let htmlBody = emailData.html;

        // Inject Unsubscribe
        if (config.includeUnsubscribe && campaignState.tunnelUrl) {
          const unsubUrl = `${campaignState.tunnelUrl}/track/unsubscribe?id=${record.id}`;
          htmlBody += `<br><br><p style="font-size:11px;color:#888;">To unsubscribe, <a href="${unsubUrl}">click here</a>.</p>`;
        }

        // Inject Tracking Pixel (must be last)
        if (config.trackOpens && campaignState.tunnelUrl) {
          const pixelUrl = `${campaignState.tunnelUrl}/track/open?id=${record.id}`;
          htmlBody += `<img src="${pixelUrl}" width="1" height="1" style="display:none;" alt="">`;
        }

        try {
          const info = await transporter.sendMail({
            from: user,
            to: emailData.to,
            subject: emailData.subject,
            html: htmlBody,
            text: emailData.text,
            attachments: emailData.attachments || []
          });

          record.status = 'Sent';
          record.messageId = info.messageId;
          record.sentAt = new Date().toISOString();

        } catch (err) {
          record.status = 'Failed';
          record.error = err.message;
        }

        // Artificial Delay
        if (sendDelayMs > 0 && i < emails.length - 1) {
          await new Promise(resolve => setTimeout(resolve, Math.max(0, sendDelayMs)));
        }
      }
      console.log("Campaign finished sending phase.");
    } catch (bgError) {
      // Mark any emails still Pending as Failed so the frontend poller reflects the crash
      campaignState.results.forEach(r => {
        if (r.status === 'Pending') {
          r.status = 'Failed';
          r.error = 'Campaign aborted unexpectedly: ' + bgError.message;
        }
      });
      console.error("Campaign background sending error:", bgError.message);
    }

  } catch (error) {
    // If we fail before dispatching background job
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: error.message });
    } else {
      console.error("Critical Campaign Error:", error);
    }
  }
});

app.listen(PORT, () => {
  console.log(`SMTP Backend Server running on port ${PORT}`);
  console.log('Start the webhook tunnel from the Interview Dashboard or Form Automation tab when needed.');
});
