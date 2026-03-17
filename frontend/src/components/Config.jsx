import API_BASE from '../api.js';
import React, { useState } from 'react';
import axios from 'axios';
import { Settings2, ShieldCheck, AlertCircle, Loader2, Server, KeyRound, Globe, Share2 } from 'lucide-react';

const Config = ({ smtpConfig, setSmtpConfig }) => {
    const [isTesting, setIsTesting] = useState(false);
    const [testResult, setTestResult] = useState(null);

    const handleTest = async () => {
        setIsTesting(true);
        setTestResult(null);
        try {
            const res = await axios.post(`${API_BASE}/test-connection`, smtpConfig);
            await axios.post(`${API_BASE}/api/settings/smtp`, smtpConfig);
            setTestResult({ success: true, message: 'Connection successful & Configuration Saved globally.' });
        } catch (err) {
            setTestResult({
                success: false,
                message: err.response?.data?.error || err.message || 'Connection failed.'
            });
        }
        setIsTesting(false);
    };

    const handleChange = (e) => {
        const { name, value, type, checked } = e.target;
        setSmtpConfig(prev => ({
            ...prev,
            [name]: type === 'checkbox' ? checked : value
        }));
    };

    return (
        <div className="flex-1 flex flex-col h-full bg-dark-900 overflow-hidden relative">
            <header className="h-16 flex items-center px-8 border-b border-white/5 bg-dark-900/50 backdrop-blur-sm z-10 shrink-0">
                <h1 className="text-xl font-semibold text-white flex items-center gap-2">
                    <Settings2 size={24} className="text-brand-400" />
                    SMTP Configuration
                </h1>
            </header>

            <main className="flex-1 p-8 overflow-auto flex justify-center items-start">
                <div className="w-full max-w-3xl space-y-6">
                    <div className="bg-brand-500/10 border border-brand-500/20 rounded-xl p-4 flex gap-4 text-brand-200 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.1)]">
                        <ShieldCheck size={24} className="text-brand-400 shrink-0" />
                        <div className="text-sm space-y-1">
                            <p className="font-semibold text-brand-300">End-to-End Local Execution</p>
                            <p className="text-brand-400/80">
                                This application runs completely on your local machine. Your SMTP credentials are <strong>never</strong> transmitted to any external servers. They are sent directly from your browser to your local Node instance to perform the SMTP handshake.
                            </p>
                        </div>
                    </div>

                    <div className="bg-dark-950 rounded-2xl border border-white/5 shadow-2xl overflow-hidden">
                        <div className="px-6 py-4 border-b border-white/5 bg-dark-900/50">
                            <h3 className="font-medium text-white text-lg">Server Details</h3>
                        </div>
                        <div className="p-6 space-y-6">

                            <div className="grid grid-cols-2 gap-6">
                                <div className="space-y-2">
                                    <label className="text-sm font-medium text-slate-400 flex items-center gap-1.5"><Server size={14} /> SMTP Host</label>
                                    <input
                                        type="text" name="host" value={smtpConfig.host} onChange={handleChange}
                                        placeholder="e.g., smtp.gmail.com"
                                        className="w-full bg-dark-900 border border-slate-700 text-white rounded-lg px-4 py-2.5 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 transition-all placeholder:text-slate-600"
                                    />
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    <div className="space-y-2">
                                        <label className="text-sm font-medium text-slate-400 flex items-center gap-1.5"><Share2 size={14} /> Port</label>
                                        <input
                                            type="text" name="port" value={smtpConfig.port} onChange={handleChange}
                                            placeholder="587, 465, 25"
                                            className="w-full bg-dark-900 border border-slate-700 text-white rounded-lg px-4 py-2.5 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 transition-all placeholder:text-slate-600"
                                        />
                                    </div>
                                    <div className="space-y-2 flex flex-col justify-end">
                                        <label className="flex items-center gap-3 cursor-pointer bg-dark-900 border border-slate-700 rounded-lg px-4 py-2.5 h-[46px] hover:bg-white/[0.02]">
                                            <input
                                                type="checkbox" name="secure" checked={smtpConfig.secure} onChange={handleChange}
                                                className="w-4 h-4 rounded text-brand-600 focus:ring-brand-500 bg-dark-800 border-slate-600"
                                            />
                                            <span className="text-sm font-medium text-slate-300">SSL/TLS</span>
                                        </label>
                                    </div>
                                </div>
                            </div>

                            <hr className="border-white/5" />

                            <div className="grid grid-cols-2 gap-6">
                                <div className="space-y-2">
                                    <label className="text-sm font-medium text-slate-400 flex items-center gap-1.5"><Globe size={14} /> Username / Email</label>
                                    <input
                                        type="text" name="user" value={smtpConfig.user} onChange={handleChange}
                                        placeholder="your.email@domain.com"
                                        className="w-full bg-dark-900 border border-slate-700 text-white rounded-lg px-4 py-2.5 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 transition-all placeholder:text-slate-600"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-sm font-medium text-slate-400 flex items-center gap-1.5"><KeyRound size={14} /> App Password</label>
                                    <input
                                        type="password" name="pass" value={smtpConfig.pass} onChange={handleChange}
                                        placeholder="••••••••••••••••"
                                        className="w-full bg-dark-900 border border-slate-700 text-white rounded-lg px-4 py-2.5 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 transition-all placeholder:text-slate-600 font-mono tracking-widest"
                                    />
                                </div>
                            </div>

                        </div>
                        <div className="px-6 py-4 border-t border-white/5 bg-dark-900/50 flex items-center justify-between">
                            <div className="flex-1">
                                {testResult && (
                                    <div className={`text-sm font-medium flex items-center gap-1.5 ${testResult.success ? 'text-emerald-400' : 'text-red-400'}`}>
                                        {testResult.success ? <ShieldCheck size={16} /> : <AlertCircle size={16} />}
                                        {testResult.message}
                                    </div>
                                )}
                            </div>
                            <button
                                onClick={handleTest}
                                disabled={isTesting || !smtpConfig.host || !smtpConfig.user || !smtpConfig.pass}
                                className="flex items-center gap-2 px-6 py-2.5 bg-brand-600 hover:bg-brand-500 border border-brand-500 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.2)] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg font-medium transition-colors"
                            >
                                {isTesting ? (
                                    <><Loader2 size={18} className="animate-spin" /> Handshaking...</>
                                ) : (
                                    'Test Connection'
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            </main>
        </div>
    );
};

export default Config;
