/**
 * Mail Merge Pro - Fully Integrated & Checked Version
 * Features: Multi-Tab Support, Email Alias, Open Tracking, Bounce Detection.
 */

// =================================================================
// ⚙️ CONFIGURATION: YOUR EMAIL ALIAS
// =================================================================
// Ensure this email is verified in your Gmail "Send mail as" settings.
const MY_SENDER_EMAIL = "unicomticapplication@gmail.com"; 
// =================================================================

const SCRIPT_PROPS = PropertiesService.getScriptProperties();

// =================================================================
// SECTION 0: MENU & SIDEBAR
// =================================================================

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Mail Merge Pro')
    .addItem('🚀 Launch Campaign Manager', 'showSidebar')
    .addSeparator()
    .addItem('⚠️ Check for Bounced Emails', 'trackDeliveryFailures')
    .addItem('🧹 Remove Duplicate Emails', 'removeDuplicateRows')
    .addToUi();
}

function showSidebar() {
  const html = HtmlService.createHtmlOutputFromFile('Sidebar').setTitle('Mail Merge Campaign Manager');
  SpreadsheetApp.getUi().showSidebar(html);
}

// =================================================================
// SECTION 1: CAMPAIGN EXECUTION
// =================================================================

function startMailMerge(options) {
  try {
    // 1. Validation
    if (!options) throw new Error("Please start via the sidebar (Launch Campaign Manager).");
    if (!options.sheetName) throw new Error("No Sheet Tab selected.");
    
    // 2. Validate Template
    try { GmailApp.getDraft(options.templateId); } 
    catch (e) { throw new Error("Template draft not found. Please check your Drafts folder or select a new template."); }
    
    // 3. Stop any existing triggers to prevent overlap
    stopMailMerge(false); // false = don't clear settings yet

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(options.sheetName);
    
    if (!sheet) throw new Error(`Sheet tab "${options.sheetName}" not found.`);

    // 4. Generate Unsubscribe IDs (if enabled)
    if (options.includeUnsubscribeLink) {
      const idColIdx = findOrCreateColumn(sheet, 'Recipient ID') - 1;
      const data = sheet.getDataRange().getValues();
      // Start from row 2 (index 1) to skip header
      for (let i = 1; i < data.length; i++) {
        // Only generate ID if email exists and ID is missing
        if (data[i][0] && !data[i][idColIdx]) {
           sheet.getRange(i + 1, idColIdx + 1).setValue(Utilities.getUuid());
        }
      }
    }

    // 5. Save Campaign Settings
    // We store these so the batch processor knows what to do
    SCRIPT_PROPS.setProperties({
      'campaignSheetId': ss.getId(),
      'campaignSheetName': options.sheetName,
      'campaignOptions': JSON.stringify(options),
      'currentBatchIndex': '0',
      ['placeholderMapping_' + ss.getId()]: JSON.stringify(options.placeholderMapping)
    });

    // 6. Start the first batch immediately
    processMailMergeBatch();
    return "Campaign started on '" + options.sheetName + "'! First batch is sending...";
  } catch (e) {
    console.error("Start Error: " + e.toString());
    return "Error: " + e.message;
  }
}

function processMailMergeBatch() {
  const properties = SCRIPT_PROPS.getProperties();
  const sheetId = properties.campaignSheetId;
  const sheetName = properties.campaignSheetName;
  const options = JSON.parse(properties.campaignOptions || '{}');
  let currentIndex = parseInt(properties.currentBatchIndex || '0', 10);
  
  // Validation: If settings are missing, stop.
  if (!sheetId || !sheetName || !options.columnMapping) {
    console.log("Batch processing stopped: Missing configuration.");
    return;
  }

  const ss = SpreadsheetApp.openById(sheetId);
  const sheet = ss.getSheetByName(sheetName);
  
  if (!sheet) {
    console.error("Target sheet tab '" + sheetName + "' no longer exists.");
    return;
  }

  const data = sheet.getDataRange().getValues();
  const headers = data[0]; 

  // Resolve Column Indexes
  const { emailCol, statusCol } = options.columnMapping;
  const emailColIdx = headers.map(h => h.toString().toLowerCase()).indexOf(emailCol.toLowerCase());
  const statusColIdx = headers.map(h => h.toString().toLowerCase()).indexOf(statusCol.toLowerCase());
  const recipientIdColIdx = headers.map(h => h.toString().toLowerCase()).indexOf('recipient id');
  
  // Ensure 'Thread ID' column exists for reply tracking
  findOrCreateColumn(sheet, 'Thread ID'); 
  const threadColIdx = headers.map(h => h.toString().toLowerCase()).indexOf('thread id');

  // Fetch Template
  let draft;
  try {
    draft = GmailApp.getDraft(options.templateId);
  } catch (e) {
    stopMailMerge(true); // Stop if draft is deleted
    console.error("Draft missing during batch processing.");
    return;
  }
  
  const subjectTemplate = draft.getMessage().getSubject();
  const bodyTemplate = draft.getMessage().getBody();
  
  // Get Web App URL for Tracking
  let webAppUrl = "";
  try { webAppUrl = ScriptApp.getService().getUrl(); } catch(e) {}
  
  let emailsSentThisBatch = 0;
  let hasMoreToSend = false;
  
  // --- BATCH LOOP ---
  for (let i = currentIndex; i < data.length; i++) {
    if (i === 0) continue; // Skip header

    const row = data[i];
    if (!row[emailColIdx]) continue; // Skip empty rows

    const emailAddress = row[emailColIdx];
    const status = row[statusColIdx];
    currentIndex = i; 

    // Send only if status is empty
    if (emailAddress && !status) {
       // Batch Size Limit Check
       if (emailsSentThisBatch >= options.batchSize) {
         hasMoreToSend = true;
         break; // Stop loop, schedule next batch
       }

      try {
        const rowData = createRowDataObject(headers, row);
        let subject = fillTemplate(subjectTemplate, rowData, options.placeholderMapping);
        let body = fillTemplate(bodyTemplate, rowData, options.placeholderMapping);

        // 1. Tracker Pixel (Opened Status)
        // We include 'tab' parameter to know which sheet to update
        if (webAppUrl && webAppUrl.includes("/exec")) {
           body += `<br><img src="${webAppUrl}?row=${i+1}&sheet=${sheetId}&tab=${encodeURIComponent(sheetName)}" width="1" height="1" style="display:none;" alt="">`;
        }

        // 2. Unsubscribe Link
        if (options.includeUnsubscribeLink && recipientIdColIdx !== -1 && row[recipientIdColIdx]) {
          const recipientId = row[recipientIdColIdx];
          const unsubscribeUrl = `${webAppUrl}?unsubscribe=true&id=${recipientId}&sheet=${sheetId}&tab=${encodeURIComponent(sheetName)}`;
          body += `<br><br><p style="font-size:11px;color:#888;">To unsubscribe, <a href="${unsubscribeUrl}">click here</a>.</p>`;
        }
        
        // 3. SEND EMAIL (Using Alias)
        GmailApp.sendEmail(emailAddress, subject, "", {
          htmlBody: body,
          from: MY_SENDER_EMAIL
        });

        // 4. Get Thread ID (Wait briefly for index)
        Utilities.sleep(2000); // Increased sleep to 2s for better consistency
        let threadId = "Unknown";
        try {
            const threads = GmailApp.search('to:"' + emailAddress + '" subject:"' + subject + '"');
            if(threads.length > 0) threadId = threads[0].getId();
        } catch(err) { console.log("Thread ID fetch failed"); }

        // 5. Update Sheet
        sheet.getRange(i + 1, statusColIdx + 1).setValue('Sent');
        findAndSetCellValue(sheet, headers, i + 1, 'Sent Date', new Date());
        findAndSetCellValue(sheet, headers, i + 1, 'Thread ID', threadId);
        
        emailsSentThisBatch++;
        
      } catch (e) {
        if (e.message.includes("Service invoked too many times")) {
          sheet.getRange(i + 1, statusColIdx + 1).setValue('Paused - Quota Limit');
          stopMailMerge(false); 
          return;
        } else {
          sheet.getRange(i + 1, statusColIdx + 1).setValue('Error: ' + e.message.substring(0, 150));
        }
      }
      // Delay to be safe (prevent rate limiting)
      Utilities.sleep(options.sendDelay * 1000);
    }
  }
  
  // Save progress
  const finalIndex = hasMoreToSend ? currentIndex : data.length;
  SCRIPT_PROPS.setProperty('currentBatchIndex', finalIndex.toString());

  // Schedule next batch or finish
  if (hasMoreToSend) {
    ScriptApp.newTrigger('processMailMergeBatch')
      .timeBased()
      .after(options.pauseDuration * 60 * 1000)
      .create();
  } else {
    stopMailMerge(false); // Finished, but keep settings for Bounce Checker
  }
}

function stopMailMerge(clearSettings = true) {
  const triggers = ScriptApp.getProjectTriggers();
  for (const trigger of triggers) {
    if (trigger.getHandlerFunction() === 'processMailMergeBatch') {
      ScriptApp.deleteTrigger(trigger);
    }
  }
  
  // Only clear settings if requested (e.g., manually stopping).
  // We usually want to keep them so "Check for Bounces" still works after the campaign ends.
  SCRIPT_PROPS.deleteProperty('currentBatchIndex');
  
  if (clearSettings) {
    SCRIPT_PROPS.deleteProperty('campaignSheetId');
    SCRIPT_PROPS.deleteProperty('campaignSheetName');
    SCRIPT_PROPS.deleteProperty('campaignOptions');
  }
  
  return "Campaign stopped.";
}

// =================================================================
// SECTION 2: WEB APP (TRACKING PIXEL & UNSUBSCRIBE)
// =================================================================

function doGet(e) {
  if (!e || !e.parameter) return HtmlService.createHtmlOutput("Tracking System Online. <br>Please deploy as 'Anyone' to function.");
  
  try {
    const sheetId = e.parameter.sheet;
    const sheetName = e.parameter.tab; 
    if (!sheetId) return;
    
    const ss = SpreadsheetApp.openById(sheetId);
    // Open the correct tab (fallback to first tab if name missing)
    const sheet = sheetName ? ss.getSheetByName(sheetName) : ss.getSheets()[0];
    if(!sheet) return;

    const data = sheet.getDataRange().getValues();
    const headers = data[0];

    // Handle Unsubscribe
    if (e.parameter.unsubscribe === 'true') {
      const recipientId = e.parameter.id;
      const recipientIdColIdx = headers.map(h => h.toString().toLowerCase()).indexOf('recipient id');
      
      if (recipientId && recipientIdColIdx !== -1) {
        // Find row with this ID
        for(let i=1; i<data.length; i++) {
           if(data[i][recipientIdColIdx] == recipientId) {
              const statusColIdx = headers.map(h => h.toString().toLowerCase()).indexOf('status');
              sheet.getRange(i + 1, statusColIdx + 1).setValue('Unsubscribed');
              return HtmlService.createHtmlOutput("<h3 style='font-family:sans-serif;'>You have been successfully unsubscribed.</h3>");
           }
        }
      }
    }

    // Handle Open Tracking
    const rowIdx = parseInt(e.parameter.row, 10);
    if (rowIdx) {
        const statusColIdx = headers.map(h => h.toString().toLowerCase()).indexOf('status');
        if (statusColIdx !== -1) {
            // Only update if currently "Sent" (don't overwrite 'Replied' or 'Unsubscribed')
            const currentStatus = sheet.getRange(rowIdx, statusColIdx + 1).getValue();
            if (currentStatus === 'Sent') {
                sheet.getRange(rowIdx, statusColIdx + 1).setValue('Opened');
            }
        }
    }
  } catch (err) {
    console.error("Tracking Error: " + err.toString());
  }
  // Return invisible pixel
  return ContentService.createTextOutput(Utilities.base64Decode("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7")).setMimeType(ContentService.MimeType.GIF);
}

// =================================================================
// SECTION 3: AUTOMATION & BOUNCES
// =================================================================

function saveAndSetupAutomation(settings) {
  try {
    SCRIPT_PROPS.setProperties({
        automationSpreadsheetId: SpreadsheetApp.getActiveSpreadsheet().getId(),
        automationSheetName: settings.sheetName,
        automationColumnMapping: JSON.stringify(settings.columnMapping),
        automationConditionalReplyEnabled: settings.conditionalReplyEnabled,
        automationQuickReplyHours: settings.quickReplyHours,
        automationQuickReplyTemplateId: settings.quickReplyTemplateId,
        automationStandardReplyTemplateId: settings.standardReplyTemplateId,
        automationNotOpenedEnabled: settings.notOpenedEnabled,
        automationNotOpenedDays: settings.notOpenedDays,
        automationNotOpenedTemplateId: settings.notOpenedTemplateId
    }, false);
    
    // Clear existing triggers
    const triggers = ScriptApp.getProjectTriggers();
    triggers.forEach(t => {
      if (['checkReplies', 'sendFollowUpIfNotOpened', 'trackDeliveryFailures'].includes(t.getHandlerFunction())) {
        ScriptApp.deleteTrigger(t);
      }
    });

    ScriptApp.newTrigger('checkReplies').timeBased().everyHours(1).create();
    ScriptApp.newTrigger('trackDeliveryFailures').timeBased().everyHours(1).create();

    if(settings.notOpenedEnabled) {
      ScriptApp.newTrigger('sendFollowUpIfNotOpened').timeBased().everyDays(1).create();
    }
    
    return "Automation Saved for sheet: " + settings.sheetName;
  } catch (e) {
    return "Error saving automation: " + e.message;
  }
}

function checkReplies() {
  const properties = SCRIPT_PROPS.getProperties();
  const spreadsheetId = properties.automationSpreadsheetId;
  const sheetName = properties.automationSheetName;
  if (!spreadsheetId || !sheetName) return;

  const columnMapping = JSON.parse(properties.automationColumnMapping || '{}');
  const conditionalReplyEnabled = properties.automationConditionalReplyEnabled === 'true';
  
  const ss = SpreadsheetApp.openById(spreadsheetId);
  const sheet = ss.getSheetByName(sheetName);
  if(!sheet) return;

  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  
  const statusColIdx = headers.map(h => h.toString().toLowerCase()).indexOf(columnMapping.statusCol.toLowerCase());
  const threadColIdx = headers.map(h => h.toString().toLowerCase()).indexOf('thread id');
  const sentDateColIdx = headers.map(h => h.toString().toLowerCase()).indexOf('sent date');
  const replyMsgColIdx = findOrCreateColumn(sheet, 'Reply Message') - 1;

  if (threadColIdx === -1 || statusColIdx === -1) return;
  const placeholderMapping = JSON.parse(properties['placeholderMapping_' + spreadsheetId] || '{}');

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const threadId = row[threadColIdx];
    const currentStatus = row[statusColIdx];

    if (threadId && ['Sent', 'Opened', 'Follow-up Sent'].includes(currentStatus)) {
      try {
        const thread = GmailApp.getThreadById(threadId);
        if (thread.getMessageCount() > 1) {
          const messages = thread.getMessages();
          const lastMessage = messages[messages.length - 1];
          
          if (!lastMessage.getFrom().includes(MY_SENDER_EMAIL)) {
            const replyDate = lastMessage.getDate();
            let newStatus = `Replied (${replyDate.toLocaleDateString()})`;
            sheet.getRange(i + 1, replyMsgColIdx + 1).setValue(lastMessage.getPlainBody().substring(0, 500));
            
            if (conditionalReplyEnabled && sentDateColIdx !== -1 && row[sentDateColIdx]) {
              const sentDate = new Date(row[sentDateColIdx]);
              const hoursDiff = (replyDate.getTime() - sentDate.getTime()) / (1000 * 60 * 60);
              const quickReplyHours = parseFloat(properties.automationQuickReplyHours);
              const followUpTemplateId = hoursDiff <= quickReplyHours ? properties.automationQuickReplyTemplateId : properties.automationStandardReplyTemplateId;

              if (followUpTemplateId) {
                 const followUpDraft = GmailApp.getDraft(followUpTemplateId);
                 const rowData = createRowDataObject(headers, row);
                 const finalBody = fillTemplate(followUpDraft.getMessage().getBody(), rowData, placeholderMapping);
                 lastMessage.reply("", { htmlBody: finalBody, from: MY_SENDER_EMAIL });
                 newStatus = `Replied & Auto-Followup Sent`;
              }
            }
            sheet.getRange(i + 1, statusColIdx + 1).setValue(newStatus);
          }
        }
      } catch (e) { console.error("Thread Check Error: " + e.toString()); }
    }
  }
}

function sendFollowUpIfNotOpened() {
  const properties = SCRIPT_PROPS.getProperties();
  const spreadsheetId = properties.automationSpreadsheetId;
  const sheetName = properties.automationSheetName;
  const notOpenedEnabled = properties.automationNotOpenedEnabled === 'true';
  const daysToWait = parseInt(properties.automationNotOpenedDays || '3', 10);
  const followUpTemplateId = properties.automationNotOpenedTemplateId;

  if (!spreadsheetId || !sheetName || !notOpenedEnabled || !followUpTemplateId) return;
  
  const ss = SpreadsheetApp.openById(spreadsheetId);
  const sheet = ss.getSheetByName(sheetName);
  if(!sheet) return;

  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  
  const statusColIdx = headers.map(h => h.toString().toLowerCase()).indexOf('status');
  const sentDateColIdx = headers.map(h => h.toString().toLowerCase()).indexOf('sent date');
  const emailColName = JSON.parse(properties.automationColumnMapping || '{}').emailCol;
  const emailColIdx = headers.map(h => h.toString().toLowerCase()).indexOf(emailColName.toLowerCase());

  if (statusColIdx === -1 || sentDateColIdx === -1 || emailColIdx === -1) return;
  
  const now = new Date().getTime();
  const followUpDraft = GmailApp.getDraft(followUpTemplateId);
  const subjectTemplate = followUpDraft.getMessage().getSubject();
  const bodyTemplate = followUpDraft.getMessage().getBody();
  const placeholderMapping = JSON.parse(properties['placeholderMapping_' + spreadsheetId] || '{}');

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const currentStatus = row[statusColIdx];
    const sentDateValue = row[sentDateColIdx];
    
    if (currentStatus === 'Sent' && sentDateValue instanceof Date) {
      const sentDate = new Date(sentDateValue).getTime();
      const daysDiff = (now - sentDate) / (1000 * 3600 * 24);
      
      if (daysDiff >= daysToWait) {
        try {
            const emailAddress = row[emailColIdx];
            const rowData = createRowDataObject(headers, row);
            let subject = fillTemplate(subjectTemplate, rowData, placeholderMapping);
            let body = fillTemplate(bodyTemplate, rowData, placeholderMapping);
            
            GmailApp.sendEmail(emailAddress, subject, "", {
                htmlBody: body,
                from: MY_SENDER_EMAIL 
            });

            sheet.getRange(i + 1, statusColIdx + 1).setValue(`Follow-up Sent`);
            Utilities.sleep(1000); 
        } catch (e) {
            sheet.getRange(i + 1, statusColIdx + 1).setValue(`Follow-up Error`);
        }
      }
    }
  }
}

// =================================================================
// 🔴 BOUNCE TRACKER (NOT DELIVERED)
// =================================================================
function trackDeliveryFailures() {
  const properties = SCRIPT_PROPS.getProperties();
  
  // Try to find the active sheet configuration
  // We prefer automation settings because they are persistent, 
  // but if not set, we look at the last campaign settings.
  const spreadsheetId = properties.automationSpreadsheetId || properties.campaignSheetId;
  const sheetName = properties.automationSheetName || properties.campaignSheetName;
  
  if (!spreadsheetId || !sheetName) {
    console.log("Bounce Checker: No active campaign settings found. Run a campaign first.");
    return;
  }
  
  const ss = SpreadsheetApp.openById(spreadsheetId);
  const sheet = ss.getSheetByName(sheetName);
  if(!sheet) return;

  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  
  let options = {};
  // Recover column mapping
  try { 
      options = JSON.parse(properties.automationColumnMapping || properties.campaignOptions || '{}'); 
      if(options.columnMapping) options = options.columnMapping; // handle nested structure
  } catch(e){}
  
  const emailColName = options.emailCol || "Email Address";
  const statusColName = options.statusCol || "Status";

  const emailColIdx = headers.map(h => h.toString().toLowerCase()).indexOf(emailColName.toLowerCase());
  const statusColIdx = headers.map(h => h.toString().toLowerCase()).indexOf(statusColName.toLowerCase());

  if (emailColIdx === -1 || statusColIdx === -1) {
    console.log("Bounce Checker: Could not find Email or Status columns.");
    return;
  }

  // Search Gmail for Bounces (last 24 hours)
  const query = 'from:mailer-daemon "Delivery Status Notification (Failure)" newer_than:1d';
  const threads = GmailApp.search(query);
  
  const bouncedEmails = [];
  threads.forEach(thread => {
    const msg = thread.getMessages()[0];
    const body = msg.getPlainBody();
    // Regex to find the email address in the bounce report
    const match = body.match(/([a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9._-]+)/);
    if(match && match[0]) {
      bouncedEmails.push(match[0].toLowerCase());
    }
  });

  // Update Sheet
  let updateCount = 0;
  for (let i = 1; i < data.length; i++) {
    const rowEmail = data[i][emailColIdx].toString().toLowerCase();
    const currentStatus = data[i][statusColIdx];

    if (bouncedEmails.includes(rowEmail)) {
        if (currentStatus !== "Not Delivered") {
            const cell = sheet.getRange(i + 1, statusColIdx + 1);
            cell.setValue("Not Delivered");
            cell.setBackground("#fca5a5"); // Light Red Background
            updateCount++;
        }
    }
  }
  console.log(`Bounce Check Complete on ${sheetName}. Updated ${updateCount} rows.`);
}

function removeDuplicateRows() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getActiveSheet();
  const data = sheet.getDataRange().getValues();
  
  if (data.length < 2) {
    SpreadsheetApp.getUi().alert("Not enough data to check for duplicates.");
    return;
  }
  
  const headers = data[0];
  let emailColIdx = headers.map(h => h.toString().toLowerCase()).indexOf("email");
  if (emailColIdx === -1) emailColIdx = headers.map(h => h.toString().toLowerCase()).indexOf("email address");
  
  if (emailColIdx === -1) {
    SpreadsheetApp.getUi().alert("Could not find an 'Email' or 'Email Address' column. Please rename your column header.");
    return;
  }
  
  const seen = new Set();
  const rowsToDelete = [];
  let duplicateCount = 0;
  
  // Keep first occurrence, delete subsequent
  for (let i = 1; i < data.length; i++) {
    const email = data[i][emailColIdx].toString().toLowerCase().trim();
    if (email) {
      if (seen.has(email)) {
        rowsToDelete.push(i + 1); // Store 1-based row index
        duplicateCount++;
      } else {
        seen.add(email);
      }
    }
  }
  
  if (duplicateCount === 0) {
    SpreadsheetApp.getUi().alert("No duplicate emails found.");
    return;
  }
  
  // Delete from bottom up
  rowsToDelete.reverse().forEach(rowIdx => {
    sheet.deleteRow(rowIdx);
  });
  
  SpreadsheetApp.getUi().alert(`✅ Removed ${duplicateCount} duplicate row(s).`);
}

// =================================================================
// SECTION 4: HELPERS
// =================================================================

function getGmailDrafts() { 
  try {
    return GmailApp.getDrafts().map(draft => {
      const msg = draft.getMessage();
      return { id: draft.getId(), subject: msg.getSubject() || "(no subject)" };
    });
  } catch (e) {
    return [{id: "ERROR", subject: "Error loading drafts: " + e.message}];
  }
}

// Get tabs of the CURRENT spreadsheet
function getSheetTabs() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    return ss.getSheets().map(s => s.getName());
  } catch (e) {
    return ["Error: " + e.message];
  }
}

function prepareSheetColumns(sheetName) { 
   try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = sheetName ? ss.getSheetByName(sheetName) : ss.getActiveSheet();
    
    if (!sheet) return [`Error: Sheet '${sheetName}' not found`];

    if(sheet.getLastRow() < 1) { 
      sheet.getRange("A1").setValue("Email Address");
      sheet.getRange("B1").setValue("Status");
    }
    findOrCreateColumn(sheet, 'Status');
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].filter(String);
    return headers;
  } catch (e) {
    return [`Error: ${e.message}`];
  }
}

function getTemplatePlaceholders(options) { 
  try {
    if (!options.templateId) return [];
    const draft = GmailApp.getDraft(options.templateId);
    const msg = draft.getMessage();
    const fullContent = msg.getSubject() + " " + msg.getBody();
    const placeholders = fullContent.match(/\{\{.*?\}\}/g) || [];
    return [...new Set(placeholders.map(p => p.replace(/[{}]/g, '')))];
  } catch (e) {
    return [];
  }
}

function getTrackingStats(options) { 
  try {
    // FIX: Handle 'active' literal from sidebar
    const ss = (options.spreadsheetId === 'active') ? 
      SpreadsheetApp.getActiveSpreadsheet() : 
      SpreadsheetApp.openById(options.spreadsheetId);

    const sheet = options.sheetName ? ss.getSheetByName(options.sheetName) : ss.getSheets()[0];
    
    if(!sheet) return { error: "Sheet Tab not found" };

    const dataRange = sheet.getDataRange();
    if (dataRange.getNumRows() < 2) return { total: 0, pending: 0, sent: 0, opened: 0, replied: 0, bounced: 0 };

    const data = dataRange.getValues();
    const headers = data[0];
    
    const statusColIdx = headers.map(h => h.toString().toLowerCase()).indexOf(options.columnMapping.statusCol.toLowerCase());
    const emailColIdx = headers.map(h => h.toString().toLowerCase()).indexOf(options.columnMapping.emailCol.toLowerCase());
    
    if (statusColIdx === -1 || emailColIdx === -1) return { error: "Email/Status column not found." };
    
    let pending = 0, sent = 0, opened = 0, replied = 0, bounced = 0;

    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      const email = row[emailColIdx];
      const status = row[statusColIdx] ? String(row[statusColIdx]).toLowerCase() : "";
      
      if (email && !status) pending++;
      if (status.startsWith('sent') || status.startsWith('follow-up')) sent++;
      if (status.startsWith('opened')) opened++;
      if (status.startsWith('replied')) replied++;
      if (status.startsWith('bounced') || status.startsWith('not delivered')) bounced++;
    }
    
    return { total: data.length - 1, pending, sent, opened, replied, bounced };
  } catch (e) {
    return { error: e.message };
  }
}

function createRowDataObject(headers, row) { 
  return headers.reduce((obj, header, index) => {
    obj[header] = row[index];
    return obj;
  }, {});
}

function fillTemplate(template, rowData, placeholderMapping) { 
  if (!template) return '';
  const mapping = placeholderMapping || {};
  return template.replace(/\{\{.*?\}\}/g, (match) => {
    const placeholder = match.replace(/[{}]/g, '');
    const mappedColumn = mapping[placeholder];
    return mappedColumn && rowData[mappedColumn] !== undefined ? rowData[mappedColumn] : match;
  });
}

function findOrCreateColumn(sheet, columnName) { 
  if (!sheet) return -1;
  const headersRange = sheet.getRange(1, 1, 1, sheet.getMaxColumns());
  const headers = headersRange.getValues()[0];
  const colIndex = headers.map(h => String(h).toLowerCase()).indexOf(columnName.toLowerCase());
  
  if (colIndex !== -1) {
    return colIndex + 1;
  } else {
    const newColIndex = headers.indexOf("") > -1 ? headers.indexOf("") + 1 : sheet.getLastColumn() + 1;
    sheet.getRange(1, newColIndex).setValue(columnName);
    return newColIndex;
  }
}

function getMailPreview(options) { 
  try {
    // FIX: Handle 'active' literal from sidebar
    const ss = (options.spreadsheetId === 'active') ? 
      SpreadsheetApp.getActiveSpreadsheet() : 
      SpreadsheetApp.openById(options.spreadsheetId);

    const sheet = options.sheetName ? ss.getSheetByName(options.sheetName) : ss.getSheets()[0];
    
    if (sheet.getLastRow() < 2) return { error: "Your sheet has no data to preview."};
    
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const firstRow = sheet.getRange(2, 1, 1, sheet.getLastColumn()).getValues()[0];

    if (!options.templateId) return { error: "Please select a template first." };

    const draft = GmailApp.getDraft(options.templateId);
    const subjectTemplate = draft.getMessage().getSubject();
    const bodyTemplate = draft.getMessage().getBody();
    const rowData = createRowDataObject(headers, firstRow);

    let subject = fillTemplate(subjectTemplate, rowData, options.placeholderMapping);
    let body = fillTemplate(bodyTemplate, rowData, options.placeholderMapping);

    return { subject, body };
  } catch (e) {
    return { error: "Preview error: " + e.message };
  }
}

function findAndSetCellValue(sheet, headers, row, columnName, value) {
  const colIdx = findOrCreateColumn(sheet, columnName) - 1;
  if(colIdx !== -1) {
    sheet.getRange(row, colIdx + 1).setValue(value);
  }
}
