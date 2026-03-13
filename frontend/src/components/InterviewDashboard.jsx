import React, { useState, useEffect, useCallback } from 'react';
import { Users, Activity, Link2, Copy, Power, ExternalLink, Code, AlertTriangle, CheckCircle, Clock } from 'lucide-react';
import axios from 'axios';

const InterviewDashboard = () => {
    const [stats, setStats] = useState({ totalSlots: 0, remainingCapacity: 0, totalRegistrations: 0 });
    const [webhookState, setWebhookState] = useState({ active: false, tunnelUrl: null });
    const [isStartingTunnel, setIsStartingTunnel] = useState(false);
    const [registrations, setRegistrations] = useState([]);
    const [authStatus, setAuthStatus] = useState(null); // { authorized: bool, reason: string }
    const [lastUpdated, setLastUpdated] = useState(null);

    const fetchStats = useCallback(() => {
        axios.get('http://localhost:3001/api/stats')
            .then(res => {
                setStats(res.data);
                setLastUpdated(new Date());
            })
            .catch(console.error);
    }, []);

    const fetchRegistrations = useCallback(() => {
        axios.get('http://localhost:3001/api/registrations')
            .then(res => setRegistrations(res.data.registrations || []))
            .catch(console.error);
    }, []);

    const fetchWebhookStatus = useCallback(() => {
        axios.get('http://localhost:3001/api/webhook/status')
            .then(res => setWebhookState(res.data))
            .catch(console.error);
    }, []);

    const checkAuth = useCallback(() => {
        axios.get('http://localhost:3001/api/auth/check')
            .then(res => setAuthStatus(res.data))
            .catch(console.error);
    }, []);

    useEffect(() => {
        fetchStats();
        fetchWebhookStatus();
        fetchRegistrations();
        checkAuth();

        // Only poll for live updates when the tunnel is active to avoid unnecessary requests
        const statsInterval = webhookState.active
            ? setInterval(() => {
                fetchStats();
                fetchRegistrations();
            }, 2000)
            : null;
        // Auth check every 30 seconds regardless
        const authInterval = setInterval(checkAuth, 30000);

        return () => {
            if (statsInterval) clearInterval(statsInterval);
            clearInterval(authInterval);
        };
    }, [fetchStats, fetchRegistrations, fetchWebhookStatus, checkAuth, webhookState.active]);

    const toggleWebhookTunnel = async () => {
        setIsStartingTunnel(true);
        try {
            if (webhookState.active) {
                await axios.post('http://localhost:3001/api/webhook/stop');
                setWebhookState({ active: false, tunnelUrl: null });
            } else {
                const res = await axios.post('http://localhost:3001/api/webhook/start');
                setWebhookState({ active: true, tunnelUrl: res.data.url });
            }
        } catch (err) {
            alert("Error toggling webhook tunnel: " + err.message);
        }
        setIsStartingTunnel(false);
    };

    const copyScript = () => {
        const script = `// COPY AND PASTE THIS ENTIRE SCRIPT INTO YOUR GOOGLE FORM'S SCRIPT EDITOR
// 1. In Google Forms, click the 3 dots (More) -> Script editor
// 2. Paste this code
// 3. Click the Save icon
// 4. Click the Clock icon (Triggers) on the left menu
// 5. Add a Trigger:
//    - Choose which function to run: onFormSubmit
//    - Select event type: On form submit
//    - Click Save (and grant permissions)

function onFormSubmit(e) {
  var WEBHOOK_URL = "${webhookState.tunnelUrl || 'START_TUNNEL_FIRST'}/api/webhook/submit";
  
  try {
    var formResponses = e.response.getItemResponses();
    var payload = {};
    
    for (var i = 0; i < formResponses.length; i++) {
      var itemResponse = formResponses[i];
      var question = itemResponse.getItem().getTitle();
      var answer = itemResponse.getResponse();
      payload[question] = answer;
    }
    
    var options = {
      'method' : 'post',
      'contentType': 'application/json',
      'headers': {
        'Bypass-Tunnel-Reminder': 'true'
      },
      'payload' : JSON.stringify(payload)
    };
    
    UrlFetchApp.fetch(WEBHOOK_URL, options);
  } catch (error) {
    Logger.log("Error sending webhook: " + error.toString());
  }
}
`;
        navigator.clipboard.writeText(script);
        alert("Script copied to clipboard!");
    };

    const filledPct = stats.totalSlots > 0
        ? Math.round(((stats.totalSlots - stats.remainingCapacity) / stats.totalSlots) * 100)
        : 0;

    return (
        <div className="flex-1 flex flex-col h-full overflow-hidden p-8 overflow-y-auto animate-in fade-in">
            <h1 className="text-xl font-semibold mb-2 flex items-center gap-2">
                <Users className="text-brand-400" /> Interview Space Dashboard
            </h1>
            {lastUpdated && (
                <p className="text-xs text-slate-500 mb-6 flex items-center gap-1">
                    <Clock size={11} /> Live – last updated {lastUpdated.toLocaleTimeString()}
                </p>
            )}

            {/* Auth Warning Banner */}
            {authStatus && !authStatus.authorized && (
                <div className="mb-6 flex items-start gap-3 bg-amber-500/10 border border-amber-500/40 text-amber-300 px-4 py-3 rounded-xl">
                    <AlertTriangle size={18} className="mt-0.5 shrink-0" />
                    <div>
                        <p className="font-semibold">Choice Eliminator: Action Required</p>
                        <p className="text-sm opacity-80">{authStatus.reason}</p>
                        <p className="text-sm mt-1 opacity-80">Go to <strong>Data Hub</strong> → click <strong>Connect Google Account</strong> to fix this.</p>
                    </div>
                </div>
            )}
            {authStatus && authStatus.authorized && (
                <div className="mb-6 flex items-center gap-3 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 px-4 py-3 rounded-xl">
                    <CheckCircle size={16} />
                    <p className="text-sm">Choice Eliminator is authorized and ready.</p>
                </div>
            )}

            {/* Stats Cards */}
            <div className="grid grid-cols-3 gap-6 mb-6">
                <div className="bg-dark-950 p-6 rounded-xl border border-white/5 shadow-xl relative overflow-hidden group">
                    <div className="absolute inset-0 bg-gradient-to-br from-brand-600/10 to-transparent group-hover:opacity-100 transition-opacity"></div>
                    <h3 className="text-sm font-medium text-slate-400 uppercase tracking-widest relative z-10">Total Registrations</h3>
                    <p className="text-5xl font-bold text-white mt-4 relative z-10">{stats.totalRegistrations}</p>
                </div>
                <div className="bg-dark-950 p-6 rounded-xl border border-white/5 shadow-xl relative overflow-hidden group">
                    <div className="absolute inset-0 bg-gradient-to-br from-emerald-600/10 to-transparent group-hover:opacity-100 transition-opacity"></div>
                    <h3 className="text-sm font-medium text-slate-400 uppercase tracking-widest relative z-10">Remaining Capacity</h3>
                    <p className="text-5xl font-bold text-emerald-400 mt-4 relative z-10">{stats.remainingCapacity}</p>
                </div>
                <div className="bg-dark-950 p-6 rounded-xl border border-white/5 shadow-xl relative overflow-hidden group">
                    <div className="absolute inset-0 bg-gradient-to-br from-blue-600/10 to-transparent group-hover:opacity-100 transition-opacity"></div>
                    <h3 className="text-sm font-medium text-slate-400 uppercase tracking-widest relative z-10">Total Slots</h3>
                    <p className="text-5xl font-bold text-blue-400 mt-4 relative z-10">{stats.totalSlots}</p>
                </div>
            </div>

            {/* Fill Progress Bar */}
            {stats.totalSlots > 0 && (
                <div className="mb-6 bg-dark-950 rounded-xl border border-white/5 p-4">
                    <div className="flex justify-between text-sm mb-2">
                        <span className="text-slate-400">Overall Capacity</span>
                        <span className="text-white font-medium">{filledPct}% filled</span>
                    </div>
                    <div className="h-3 bg-dark-800 rounded-full overflow-hidden">
                        <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                                width: `${filledPct}%`,
                                background: filledPct > 80 ? '#ef4444' : filledPct > 50 ? '#f59e0b' : '#10b981'
                            }}
                        />
                    </div>
                </div>
            )}

            <div className="grid grid-cols-2 gap-6 flex-1 min-h-0">
                {/* Webhook Setup Section */}
                <div className="bg-dark-950 rounded-xl border border-white/5 shadow-xl flex flex-col overflow-hidden">
                    <div className="p-4 border-b border-white/5 bg-dark-900/50 flex items-center justify-between">
                        <h3 className="font-semibold text-white flex items-center gap-2">
                            <Link2 className="text-brand-400" size={18} /> Google Form Webhook
                        </h3>
                        <button
                            onClick={toggleWebhookTunnel}
                            disabled={isStartingTunnel}
                            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${webhookState.active ? 'bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30' : 'bg-brand-600 text-white hover:bg-brand-500 disabled:opacity-50'}`}
                        >
                            <Power size={14} /> {isStartingTunnel ? 'Connecting...' : webhookState.active ? 'Tunnel Active' : 'Start Tunnel'}
                        </button>
                    </div>

                    <div className="p-6 flex-1 overflow-auto">
                        {!webhookState.active ? (
                            <div className="flex flex-col items-center justify-center h-full text-center text-slate-400 space-y-4">
                                <Activity size={48} className="text-slate-600" />
                                <p>Start the webhook tunnel to generate your Google Forms integration script.</p>
                                <p className="text-sm">This creates a secure public URL so Google Forms can instantly send data to your local app when someone hits Submit.</p>
                            </div>
                        ) : (
                            <div className="space-y-6 animate-in slide-in-from-bottom-4">
                                <div>
                                    <div className="text-sm font-medium text-slate-300 mb-2">1. Your Public Webhook URL</div>
                                    <div className="bg-dark-900 border border-emerald-500/30 p-3 rounded-lg flex items-center gap-3">
                                        <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></div>
                                        <code className="text-emerald-400 text-xs flex-1 break-all">{webhookState.tunnelUrl}/api/webhook/submit</code>
                                    </div>
                                </div>

                                <div>
                                    <div className="flex items-center justify-between mb-2">
                                        <div className="text-sm font-medium text-slate-300">2. Google Apps Script</div>
                                        <button onClick={copyScript} className="text-xs flex items-center gap-1 text-brand-400 hover:text-brand-300 transition-colors">
                                            <Copy size={12} /> Copy Script
                                        </button>
                                    </div>
                                    <p className="text-xs text-slate-400 mb-3">Paste into your Google Form's Script Editor (3 dots &gt; Script editor) and set an "On form submit" trigger.</p>
                                    <div className="relative group">
                                        <pre className="bg-dark-900 border border-white/10 rounded-lg p-4 text-[11px] text-slate-300 overflow-x-auto font-mono">
                                            {`function onFormSubmit(e) {
  var WEBHOOK_URL = "${webhookState.tunnelUrl}/api/webhook/submit";
  try {
    var formResponses = e.response.getItemResponses();
    var payload = {};
    for (var i = 0; i < formResponses.length; i++) {
        var question = formResponses[i].getItem().getTitle();
        payload[question] = formResponses[i].getResponse();
    }
    UrlFetchApp.fetch(WEBHOOK_URL, {
      'method': 'post',
      'contentType': 'application/json',
      'headers': { 'Bypass-Tunnel-Reminder': 'true' },
      'payload': JSON.stringify(payload)
    });
  } catch (error) { Logger.log(error); }
}`}
                                        </pre>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Live Registrations Feed */}
                <div className="bg-dark-950 rounded-xl border border-white/5 shadow-xl flex flex-col overflow-hidden">
                    <div className="p-4 border-b border-white/5 bg-dark-900/50 flex items-center justify-between">
                        <h3 className="font-semibold text-white flex items-center gap-2">
                            <Activity className="text-brand-400" size={18} /> Live Registrations
                        </h3>
                        {webhookState.active && (
                            <span className="text-xs text-emerald-400 flex items-center gap-1">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse inline-block" />
                                Listening
                            </span>
                        )}
                    </div>
                    <div className="flex-1 overflow-auto">
                        {registrations.length === 0 ? (
                            <div className="flex flex-col items-center justify-center h-full p-6 text-center text-slate-500">
                                <Code size={32} className="mb-4 text-slate-700" />
                                <p>Awaiting form submissions via webhook.</p>
                                {webhookState.active && (
                                    <p className="text-sm text-emerald-500/70 mt-2 animate-pulse">Tunnel connected. Listening for events...</p>
                                )}
                            </div>
                        ) : (
                            <div className="divide-y divide-white/5">
                                {registrations.map((reg, i) => (
                                    <div key={i} className="px-4 py-3 hover:bg-white/[0.02] transition-colors">
                                        <div className="flex items-center justify-between">
                                            <div>
                                                <p className="text-sm font-medium text-white">{reg.name}</p>
                                                <p className="text-xs text-slate-400">{reg.email}</p>
                                            </div>
                                            <div className="text-right">
                                                <p className="text-xs text-brand-400 font-medium">{reg.slot}</p>
                                                <p className="text-xs text-slate-500">{new Date(reg.timestamp).toLocaleTimeString()}</p>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
export default InterviewDashboard;
