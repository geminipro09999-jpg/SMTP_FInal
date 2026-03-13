import React, { useState, useEffect } from 'react';
import { Play, CheckCircle, AlertCircle, RefreshCw, Eye, XOctagon, Database } from 'lucide-react';
import axios from 'axios';

const Dashboard = ({ data, emailColumn, emailTemplate, smtpConfig, columns, googleToken, sheetDetails }) => {
    const [isLaunchHovered, setIsLaunchHovered] = useState(false);

    // Campaign State
    const [campaignStatus, setCampaignStatus] = useState('IDLE'); // IDLE, SENDING, COMPLETE
    const [progress, setProgress] = useState({ sent: 0, failed: 0, total: 0 });
    const [liveResults, setLiveResults] = useState([]);

    // Sync State
    const [isSyncing, setIsSyncing] = useState(false);
    const [syncResult, setSyncResult] = useState(null);
    const [isScanningBounces, setIsScanningBounces] = useState(false);
    const [isScanningReplies, setIsScanningReplies] = useState(false);

    // New Feature Toggles
    const [configToggles, setConfigToggles] = useState({
        trackOpens: true,
        includeUnsubscribe: true,
        sendDelaySeconds: 1 // Artificial delay to avoid rate limits
    });

    const isDataReady = data && data.length > 0 && emailColumn;
    const isComposerReady = emailTemplate && emailTemplate.subject && emailTemplate.body;
    const isSmtpReady = smtpConfig && smtpConfig.host && smtpConfig.user && smtpConfig.pass;

    const canLaunch = isDataReady && isComposerReady && isSmtpReady && campaignStatus !== 'SENDING';

    const generateHtml = (text, row) => {
        let result = text;
        columns.forEach(col => {
            const regex = new RegExp(`{{${col}}}`, 'g');
            result = result.replace(regex, row[col] !== undefined ? row[col] : '');
        });
        return result;
    };

    // Polling effect for Tracking updates
    useEffect(() => {
        let interval;
        if (campaignStatus === 'SENDING' || campaignStatus === 'COMPLETE') {
            interval = setInterval(async () => {
                try {
                    const res = await axios.get('http://localhost:3001/campaign/status');
                    if (res.data && res.data.results) {
                        setLiveResults(res.data.results);

                        const sentCount = res.data.results.filter(r => ['Sent', 'Opened', 'Unsubscribed', 'Bounced', 'Replied'].includes(r.status)).length;
                        const failedCount = res.data.results.filter(r => r.status === 'Failed').length;

                        setProgress({
                            total: res.data.results.length,
                            sent: sentCount,
                            failed: failedCount
                        });

                        if ((sentCount + failedCount) === res.data.results.length && campaignStatus === 'SENDING') {
                            setCampaignStatus('COMPLETE');
                        }
                    }
                } catch (err) {
                    console.error("Polling Error:", err);
                }
            }, 3000);
        }
        return () => clearInterval(interval);
    }, [campaignStatus]);


    const handleLaunch = async () => {
        if (!canLaunch) return;

        const confirmLaunch = window.confirm(`You are about to send ${data.length} emails. Proceed?`);
        if (!confirmLaunch) return;

        setCampaignStatus('SENDING');
        setProgress({ sent: 0, failed: 0, total: data.length });
        setLiveResults([]);
        setSyncResult(null);

        const emailsPayload = data.map((row, idx) => ({
            rowIndex: idx, // Pass the original row index for Google Sheets syncing later
            to: row[emailColumn],
            subject: generateHtml(emailTemplate.subject, row),
            html: generateHtml(emailTemplate.body, row),
            text: "Please view this email in an HTML-compatible client.",
            attachments: emailTemplate.attachments || []
        }));

        try {
            await axios.post('http://localhost:3001/send-campaign', {
                host: smtpConfig.host,
                port: smtpConfig.port,
                secure: smtpConfig.secure,
                user: smtpConfig.user,
                pass: smtpConfig.pass,
                emails: emailsPayload,
                config: configToggles
            });
        } catch (error) {
            console.error("Failed to launch campaign:", error);
            alert("Error launching campaign. Is the backend running?");
            setCampaignStatus('IDLE');
        }
    };

    const handleScanBounces = async () => {
        setIsScanningBounces(true);
        try {
            const res = await axios.get('http://localhost:3001/api/campaign/check-bounces');
            if (res.data.success) {
                setLiveResults(res.data.results);
                alert(`Found ${res.data.bounceCount} bounces!`);
            }
        } catch (e) {
            alert("Failed to scan bounces. Make sure you are authenticated with Google.");
        }
        setIsScanningBounces(false);
    };

    const handleScanReplies = async () => {
        setIsScanningReplies(true);
        try {
            const res = await axios.get('http://localhost:3001/api/campaign/check-replies');
            if (res.data.success) {
                setLiveResults(res.data.results);
                alert(`Found ${res.data.replyCount} replies!`);
            }
        } catch (e) {
            alert("Failed to scan replies. Make sure you are authenticated with Google.");
        }
        setIsScanningReplies(false);
    };

    // --- Google Sheets Sync Logic ---
    const handleSyncToGoogleSheets = async () => {
        if (!googleToken || !sheetDetails || !sheetDetails.id) {
            alert("No Google Sheet connected. Ensure you imported data from Google Sheets first.");
            return;
        }

        setIsSyncing(true);
        setSyncResult(null);

        try {
            // We need to figure out where to write. Let's assume the sheet data starts on Row 2 (Row 1 is headers).
            // We'll write to a new column on the far right. Let's find the next empty column letter.
            const totalCols = columns.length;
            const statusColLetter = String.fromCharCode(65 + totalCols); // A + length
            const timestampColLetter = String.fromCharCode(65 + totalCols + 1);

            // 1. Write headers
            const headerRange = `${sheetDetails.tab ? `'${sheetDetails.tab}'!` : ''}${statusColLetter}1:${timestampColLetter}1`;
            await axios.put(
                `https://sheets.googleapis.com/v4/spreadsheets/${sheetDetails.id}/values/${headerRange}?valueInputOption=USER_ENTERED`,
                { values: [["Campaign Status", "Last Updated"]] },
                { headers: { Authorization: `Bearer ${googleToken}` } }
            );

            // 2. Prepare row data payload.
            // Data array is ordered 0 to N. Range starts at Row 2.
            const updates = liveResults.map(r => {
                let displayTime = '';
                if (r.repliedAt) displayTime = `Replied: ${new Date(r.repliedAt).toLocaleString()}`;
                else if (r.unsubAt) displayTime = `Unsub: ${new Date(r.unsubAt).toLocaleString()}`;
                else if (r.openedAt) displayTime = `Opened: ${new Date(r.openedAt).toLocaleString()}`;
                else if (r.sentAt) displayTime = `Sent: ${new Date(r.sentAt).toLocaleString()}`;

                return [r.status, displayTime];
            });

            const dataRange = `${sheetDetails.tab ? `'${sheetDetails.tab}'!` : ''}${statusColLetter}2:${timestampColLetter}${2 + updates.length - 1}`;

            // 3. Batch Write rows
            await axios.put(
                `https://sheets.googleapis.com/v4/spreadsheets/${sheetDetails.id}/values/${dataRange}?valueInputOption=USER_ENTERED`,
                { values: updates },
                { headers: { Authorization: `Bearer ${googleToken}` } }
            );

            setSyncResult('success');

        } catch (err) {
            console.error("Google Sheets Sync Error:", err);
            setSyncResult('error');
        }
        setIsSyncing(false);
    };

    const renderStatusBadge = (status) => {
        switch (status) {
            case 'Pending': return <span className="px-2 py-0.5 rounded text-xs bg-slate-800 text-slate-400">Pending</span>;
            case 'Sent': return <span className="px-2 py-0.5 rounded text-xs bg-emerald-500/10 text-emerald-400">Sent</span>;
            case 'Opened': return <span className="px-2 py-0.5 rounded text-xs bg-brand-500/20 text-brand-300 flex items-center gap-1"><Eye size={12} /> Opened</span>;
            case 'Unsubscribed': return <span className="px-2 py-0.5 rounded text-xs bg-amber-500/20 text-amber-400 flex items-center gap-1"><XOctagon size={12} /> Unsubscribed</span>;
            case 'Failed': return <span className="px-2 py-0.5 rounded text-xs bg-red-500/10 text-red-400">Failed</span>;
            case 'Bounced': return <span className="px-2 py-0.5 rounded text-xs bg-red-500/20 text-red-500 flex items-center gap-1"><AlertCircle size={12} /> Bounced</span>;
            case 'Replied': return <span className="px-2 py-0.5 rounded text-xs bg-blue-500/20 text-blue-400 flex items-center gap-1"><CheckCircle size={12} /> Replied</span>;
            default: return status;
        }
    };

    return (
        <div className="flex-1 flex flex-col h-full bg-dark-900 overflow-hidden relative">
            <header className="h-16 flex items-center justify-between px-8 border-b border-white/5 bg-dark-900/50 backdrop-blur-sm z-10 shrink-0">
                <h1 className="text-xl font-semibold text-white flex items-center gap-2">
                    <Play size={24} className="text-brand-400" />
                    Campaign Dashboard
                </h1>
                {campaignStatus !== 'IDLE' && (
                    <div className="flex gap-4 items-center">
                        <div className="text-sm font-medium text-emerald-400">Sent: {progress.sent}</div>
                        <div className="text-sm font-medium text-red-400">Failed: {progress.failed}</div>
                        <div className="text-sm font-medium text-slate-400">Total: {progress.total}</div>
                        {campaignStatus === 'SENDING' && <RefreshCw size={16} className="text-brand-400 animate-spin" />}
                    </div>
                )}
            </header>

            <main className="flex-1 p-8 overflow-y-auto flex flex-col items-center justify-start gap-8">

                {campaignStatus === 'IDLE' ? (
                    <div className="w-full max-w-4xl flex flex-col gap-6 animate-in slide-in-from-bottom-4 duration-500">
                        {/* Pre-flight Checklist */}
                        <div className="bg-dark-950/80 rounded-2xl border border-white/5 p-8 shadow-2xl backdrop-blur-sm">
                            <h2 className="text-2xl font-bold text-white mb-6">Pre-Flight Checklist</h2>

                            <div className="space-y-4">
                                <div className="flex items-center gap-4 p-4 rounded-xl bg-dark-900 border border-white/5">
                                    {isDataReady ? <CheckCircle className="text-emerald-500" size={24} /> : <AlertCircle className="text-amber-500" size={24} />}
                                    <div>
                                        <h3 className="font-semibold text-white text-lg">Data Hub</h3>
                                        <p className="text-sm text-slate-400">
                                            {isDataReady ? `Ready. Data source mapped to "${emailColumn}" column.` : "Not ready. Import data and map the email column."}
                                        </p>
                                    </div>
                                </div>
                                <div className="flex items-center gap-4 p-4 rounded-xl bg-dark-900 border border-white/5">
                                    {isComposerReady ? <CheckCircle className="text-emerald-500" size={24} /> : <AlertCircle className="text-amber-500" size={24} />}
                                    <div>
                                        <h3 className="font-semibold text-white text-lg">Composer</h3>
                                        <p className="text-sm text-slate-400">
                                            {isComposerReady ? "Ready. Subject and html template are populated." : "Not ready. Enter a subject and body."}
                                        </p>
                                    </div>
                                </div>
                                <div className="flex items-center gap-4 p-4 rounded-xl bg-dark-900 border border-white/5">
                                    {isSmtpReady ? <CheckCircle className="text-emerald-500" size={24} /> : <AlertCircle className="text-amber-500" size={24} />}
                                    <div>
                                        <h3 className="font-semibold text-white text-lg">SMTP Config</h3>
                                        <p className="text-sm text-slate-400">
                                            {isSmtpReady ? `Ready. Configured for ${smtpConfig.host}.` : "Not ready. Enter valid SMTP credentials in Config."}
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Campaign Settings Map */}
                        <div className="bg-dark-950/80 rounded-2xl border border-white/5 p-8 shadow-2xl backdrop-blur-sm">
                            <h2 className="text-lg font-bold text-white mb-4">Launch Settings</h2>
                            <div className="grid grid-cols-2 gap-4">
                                <label className="flex items-center gap-3 p-4 border border-white/5 rounded-xl cursor-pointer hover:bg-white/5 transition-colors">
                                    <input
                                        type="checkbox"
                                        checked={configToggles.trackOpens}
                                        onChange={(e) => setConfigToggles(p => ({ ...p, trackOpens: e.target.checked }))}
                                        className="w-5 h-5 accent-brand-500"
                                    />
                                    <div>
                                        <p className="text-white font-medium text-sm">Track Opens</p>
                                        <p className="text-xs text-slate-400">Embeds an invisible 1x1 pixel via secure LocalTunnel.</p>
                                    </div>
                                </label>
                                <label className="flex items-center gap-3 p-4 border border-white/5 rounded-xl cursor-pointer hover:bg-white/5 transition-colors">
                                    <input
                                        type="checkbox"
                                        checked={configToggles.includeUnsubscribe}
                                        onChange={(e) => setConfigToggles(p => ({ ...p, includeUnsubscribe: e.target.checked }))}
                                        className="w-5 h-5 accent-brand-500"
                                    />
                                    <div>
                                        <p className="text-white font-medium text-sm">Include Unsubscribe Link</p>
                                        <p className="text-xs text-slate-400">Appends an automated opt-out link to the footer.</p>
                                    </div>
                                </label>

                                <div className="col-span-2 flex items-center justify-between p-4 border border-white/5 rounded-xl">
                                    <div>
                                        <p className="text-white font-medium text-sm">Sending Delay Strategy</p>
                                        <p className="text-xs text-slate-400">Add pause between emails to mimic human sending and avoid spam filters.</p>
                                    </div>
                                    <select
                                        value={configToggles.sendDelaySeconds}
                                        onChange={(e) => setConfigToggles(p => ({ ...p, sendDelaySeconds: Number(e.target.value) }))}
                                        className="bg-dark-900 border border-slate-700 text-white rounded-lg px-3 py-1.5 focus:border-brand-500 text-sm"
                                    >
                                        <option value="0">Send as fast as possible (DANGER)</option>
                                        <option value="1">1 Second wait</option>
                                        <option value="5">5 Second wait</option>
                                        <option value="15">15 Second wait</option>
                                    </select>
                                </div>
                            </div>
                        </div>

                        {/* Launch Action */}
                        <div className="text-center pb-12">
                            <button
                                onClick={handleLaunch}
                                disabled={!canLaunch}
                                onMouseEnter={() => setIsLaunchHovered(true)}
                                onMouseLeave={() => setIsLaunchHovered(false)}
                                className={`
                                    relative group overflow-hidden rounded-2xl px-12 py-5 font-bold text-xl
                                    transition-all duration-300 transform shadow-2xl
                                    ${canLaunch
                                        ? 'bg-brand-500 text-white hover:scale-105 hover:bg-brand-400 shadow-brand-500/30'
                                        : 'bg-dark-800 text-slate-500 cursor-not-allowed opacity-50'}
                                `}
                            >
                                <div className="absolute inset-0 w-full h-full bg-gradient-to-r from-transparent via-white/20 to-transparent -translate-x-full group-hover:animate-[shimmer_1.5s_infinite]"></div>
                                <span className="flex items-center gap-3 relative z-10">
                                    <Play size={28} className={isLaunchHovered && canLaunch ? "animate-pulse" : ""} />
                                    Launch Campaign
                                </span>
                            </button>
                            {!canLaunch && (
                                <p className="mt-4 text-sm text-slate-500 animate-pulse">Complete the pre-flight checklist to unlock launch.</p>
                            )}
                        </div>
                    </div>
                ) : (
                    // Live Tracking View
                    <div className="w-full max-w-5xl flex flex-col gap-6 animate-in fade-in duration-700">
                        <div className="bg-dark-950 p-6 rounded-xl border border-white/5 flex items-center justify-between shadow-sm">
                            <div>
                                <h2 className="text-lg font-bold text-white mb-1">
                                    {campaignStatus === 'SENDING' ? 'Campaign In Progress...' : 'Campaign Complete.'}
                                </h2>
                                <p className="text-sm text-slate-400">
                                    {campaignStatus === 'SENDING' ? 'Emails are being dispatched locally. Do not close this app.' : 'All emails have been processed.'}
                                </p>
                            </div>

                            <div className="flex gap-4 items-center">
                                {campaignStatus === 'SENDING' ? (
                                    <div className="relative w-12 h-12 flex items-center justify-center">
                                        <div className="absolute inset-0 rounded-full border-t-2 border-brand-500 animate-spin"></div>
                                        <div className="absolute inset-2 rounded-full border-b-2 border-emerald-500 animate-spin" style={{ animationDirection: 'reverse', animationDuration: '1.5s' }}></div>
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-3">
                                        {googleToken && (
                                            <>
                                                <button onClick={handleScanBounces} disabled={isScanningBounces} className="flex items-center gap-2 px-4 py-2 bg-red-500/10 text-red-400 hover:bg-red-500/20 font-medium rounded-lg transition-colors border border-red-500/20 disabled:opacity-50">
                                                    {isScanningBounces ? <RefreshCw className="animate-spin" size={16} /> : <AlertCircle size={16} />}
                                                    Scan Bounces
                                                </button>
                                                <button onClick={handleScanReplies} disabled={isScanningReplies} className="flex items-center gap-2 px-4 py-2 bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 font-medium rounded-lg transition-colors border border-blue-500/20 disabled:opacity-50">
                                                    {isScanningReplies ? <RefreshCw className="animate-spin" size={16} /> : <CheckCircle size={16} />}
                                                    Scan Replies
                                                </button>
                                            </>
                                        )}
                                        {googleToken && sheetDetails && sheetDetails.id && (
                                            <button
                                                onClick={handleSyncToGoogleSheets}
                                                disabled={isSyncing}
                                                className="flex items-center gap-2 px-5 py-2.5 bg-brand-600 hover:bg-brand-500 text-white font-medium rounded-lg transition-colors shadow-lg shadow-brand-500/20 disabled:opacity-50"
                                            >
                                                {isSyncing ? <RefreshCw className="animate-spin" size={18} /> : <Database size={18} />}
                                                Sync Results
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Sync Result Feedback */}
                        {syncResult === 'success' && (
                            <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 p-4 rounded-lg flex items-center gap-3">
                                <CheckCircle size={20} />
                                Campaign statuses successfully written back to your Google Sheet!
                            </div>
                        )}
                        {syncResult === 'error' && (
                            <div className="bg-red-500/10 border border-red-500/30 text-red-400 p-4 rounded-lg flex items-center gap-3">
                                <AlertCircle size={20} />
                                Failed to sync to Google Sheets. Please ensure your token isn't expired and you have edit access.
                            </div>
                        )}

                        {/* Live Data Grid */}
                        <div className="bg-dark-950 rounded-xl border border-white/5 overflow-hidden shadow-sm min-h-[400px] flex flex-col">
                            <div className="px-6 py-4 bg-dark-900 border-b border-white/5 shrink-0">
                                <h3 className="font-medium text-white flex gap-2 items-center">
                                    Live Dispatch Log
                                    <span className="text-xs bg-dark-800 text-slate-400 px-2 py-0.5 rounded">Polling Active</span>
                                </h3>
                            </div>
                            <div className="flex-1 overflow-auto">
                                <table className="w-full text-left border-collapse">
                                    <thead>
                                        <tr>
                                            <th className="sticky top-0 bg-dark-900 px-6 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wider border-b border-white/5 z-10">Recipient</th>
                                            <th className="sticky top-0 bg-dark-900 px-6 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wider border-b border-white/5 z-10">Status</th>
                                            <th className="sticky top-0 bg-dark-900 px-6 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wider border-b border-white/5 z-10">Timestamps</th>
                                            <th className="sticky top-0 bg-dark-900 px-6 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wider border-b border-white/5 z-10">Errors</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {liveResults.map((record, idx) => (
                                            <tr key={record.id} className="hover:bg-white/[0.02] border-b border-white/10 last:border-0 transition-colors">
                                                <td className="px-6 py-3 text-sm text-slate-300 font-medium">
                                                    {record.email}
                                                </td>
                                                <td className="px-6 py-3">
                                                    {renderStatusBadge(record.status)}
                                                </td>
                                                <td className="px-6 py-3 text-xs text-slate-500 space-y-1">
                                                    {record.sentAt && <div>Sent: {new Date(record.sentAt).toLocaleTimeString()}</div>}
                                                    {record.openedAt && <div className="text-brand-300">Opened: {new Date(record.openedAt).toLocaleTimeString()}</div>}
                                                    {record.unsubAt && <div className="text-amber-400">Unsub: {new Date(record.unsubAt).toLocaleTimeString()}</div>}
                                                    {record.repliedAt && <div className="text-blue-400">Replied: {new Date(record.repliedAt).toLocaleTimeString()}</div>}
                                                </td>
                                                <td className="px-6 py-3 text-xs text-red-400 max-w-[200px] truncate">
                                                    {record.error || '-'}
                                                </td>
                                            </tr>
                                        ))}
                                        {liveResults.length === 0 && (
                                            <tr>
                                                <td colSpan="4" className="text-center py-8 text-slate-500 text-sm">Waiting for dispatcher to start...</td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}
            </main>
        </div>
    );
};

export default Dashboard;
