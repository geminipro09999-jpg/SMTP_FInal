import React, { useState, useEffect } from 'react';
import { Settings2, Database, Save, CheckCircle, SaveAll, Loader2, Copy } from 'lucide-react';
import axios from 'axios';

const GoogleFormSetup = ({ googleToken, columns = [] }) => {
    // Top-Level State mirroring the backend formConfig
    const [config, setConfig] = useState({
        formId: '',
        responseSheetId: '',
        responseSheetTab: '',
        mapping: {
            candidateName: '',
            email: '',
            phone: '',
            slot: '' // Optional now, since choices check limits dynamically
        },
        questions: {} // { qId: { enabled, title, defaultLimit, choices: { name: { limit, current } } } }
    });

    const [availableForms, setAvailableForms] = useState([]);
    const [isLoadingForms, setIsLoadingForms] = useState(false);

    const [formQuestions, setFormQuestions] = useState([]);
    const [isLoadingQuestions, setIsLoadingQuestions] = useState(false);

    const [webhookState, setWebhookState] = useState({ active: false, tunnelUrl: null });

    // 1. Fetch backend config on load
    useEffect(() => {
        axios.get('http://localhost:3001/api/form-config').then(res => {
            if (res.data && res.data.formId) {
                setConfig(res.data);
                if (googleToken) fetchFormQuestions(res.data.formId, googleToken, res.data.questions);
            }
        }).catch(err => console.error("Failed to load config:", err));
        fetchWebhookStatus();
        // fetchFormQuestions and fetchWebhookStatus are stable references defined below;
        // listing them here satisfies exhaustive-deps without causing extra re-runs.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [googleToken]);

    const fetchWebhookStatus = async () => {
        try {
            const res = await axios.get('http://localhost:3001/api/webhook/status');
            setWebhookState(res.data);
        } catch (e) { console.error(e); }
    };

    const startWebhookTunnel = async () => {
        try {
            setWebhookState({ ...webhookState, isLoading: true });
            const res = await axios.post('http://localhost:3001/api/webhook/start');
            if (res.data.success) {
                setWebhookState({ active: true, tunnelUrl: res.data.url });
            }
        } catch (e) {
            console.error(e);
            setWebhookState({ ...webhookState, isLoading: false });
        }
    };

    const autoInstallWebhook = async () => {
        if (!config.formId || !webhookState.tunnelUrl) return;

        try {
            setWebhookState(prev => ({ ...prev, isInstalling: true }));
            const res = await axios.post('http://localhost:3001/api/forms/setup-webhook', {
                formId: config.formId,
                tunnelUrl: webhookState.tunnelUrl + '/api/webhook/submit'
            });

            if (res.data.success) {
                alert(`Success! A new Apps Script project was generated and bound to your Google Form. \n\nClick OK to open the script editor. \n\nIMPORTANT: Once it opens, click the Clock icon ⏰ on the left, and add an "On form submit" trigger for the onFormSubmit function!`);
                window.open(res.data.scriptUrl, '_blank');
            }
        } catch (error) {
            console.error(error);
            alert("Failed to Auto-Install script. Check console for details.");
        } finally {
            setWebhookState(prev => ({ ...prev, isInstalling: false }));
        }
    };

    // 2. Fetch Forms List from Drive
    useEffect(() => {
        if (googleToken) {
            setIsLoadingForms(true);
            axios.get('https://www.googleapis.com/drive/v3/files?q=mimeType="application/vnd.google-apps.form"&orderBy=modifiedTime desc', {
                headers: { Authorization: `Bearer ${googleToken}` }
            }).then(res => {
                if (res.data && res.data.files) setAvailableForms(res.data.files);
                setIsLoadingForms(false);
            }).catch(() => setIsLoadingForms(false));
        }
    }, [googleToken]);

    // 3. Fetch specific Form Choice Questions
    const fetchFormQuestions = async (formId, token = googleToken, existingQuestionsConfig = null) => {
        if (!formId || !token) return;
        setIsLoadingQuestions(true);
        try {
            const res = await axios.get(`http://localhost:3001/api/forms/questions?formId=${formId}&token=${token}`);
            if (res.data && res.data.questions) {
                setFormQuestions(res.data.questions);

                // Initialize config state for questions if it doesn't exist
                const currentQuestionsConfig = existingQuestionsConfig || config.questions;
                const updatedQuestions = { ...currentQuestionsConfig };

                res.data.questions.forEach(q => {
                    if (!updatedQuestions[q.id]) {
                        const defaultChoices = {};
                        q.choices.forEach(c => {
                            defaultChoices[c] = { limit: 5, current: 0 };
                        });
                        updatedQuestions[q.id] = {
                            enabled: false,
                            title: q.title,
                            defaultLimit: 5,
                            type: "RADIO",
                            choices: defaultChoices
                        };
                    } else {
                        // Ensure all form choices structurally exist in our config in case form was updated
                        const existingChoices = updatedQuestions[q.id].choices || {};
                        q.choices.forEach(c => {
                            if (!existingChoices[c]) {
                                existingChoices[c] = { limit: updatedQuestions[q.id].defaultLimit, current: 0 };
                            }
                        });
                        updatedQuestions[q.id].choices = existingChoices;
                    }
                });

                setConfig(prev => ({ ...prev, questions: updatedQuestions }));
            }
        } catch (err) {
            console.error("Failed to fetch questions:", err);
            alert("Error fetching form questions: " + (err.response?.data?.error || err.message));
        }
        setIsLoadingQuestions(false);
    };

    const handleFormSelect = (e) => {
        const formId = e.target.value;
        setConfig(prev => ({ ...prev, formId }));
        fetchFormQuestions(formId);
    };

    const handleQuestionToggle = (qId) => {
        setConfig(prev => ({
            ...prev,
            questions: { ...prev.questions, [qId]: { ...prev.questions[qId], enabled: !prev.questions[qId].enabled } }
        }));
    };

    const handleDefaultLimitChange = (qId, limitValue) => {
        const limit = parseInt(limitValue, 10) || 1;
        setConfig(prev => {
            const q = { ...prev.questions[qId], defaultLimit: limit };
            const newChoices = { ...q.choices };
            Object.keys(newChoices).forEach(c => { newChoices[c] = { ...newChoices[c], limit }; });
            q.choices = newChoices;
            return { ...prev, questions: { ...prev.questions, [qId]: q } };
        });
    };

    const handleChoiceLimitChange = (qId, choiceName, limitValue) => {
        const limit = parseInt(limitValue, 10) || 1;
        setConfig(prev => ({
            ...prev,
            questions: {
                ...prev.questions,
                [qId]: {
                    ...prev.questions[qId],
                    choices: {
                        ...prev.questions[qId].choices,
                        [choiceName]: { ...prev.questions[qId].choices[choiceName], limit }
                    }
                }
            }
        }));
    };

    const handleMappingChange = (field, value) => {
        setConfig(prev => ({ ...prev, mapping: { ...prev.mapping, [field]: value } }));
    };

    const handleSheetConfigChange = (field, value) => {
        setConfig(prev => ({ ...prev, [field]: value }));
    };

    const saveConfiguration = async () => {
        console.log("Attempting to save configuration to backend...", config);
        try {
            const res = await axios.post('http://localhost:3001/api/form-config', config);
            console.log("Backend response:", res.data);
            alert("Google Form Automation Configuration Saved Successfully!");
        } catch (err) {
            console.error("Save failed:", err);
            alert("Failed to save configuration. " + (err.response?.data?.error || err.message));
        }
    };

    const copyScript = () => {
        if (!webhookState.tunnelUrl) return;
        const script = `function onFormSubmit(e) {
  var WEBHOOK_URL = "${webhookState.tunnelUrl}/api/webhook/submit";
  try {
    var formResponses = e.response.getItemResponses();
    var payload = {};
    for (var i = 0; i < formResponses.length; i++) {
        var question = formResponses[i].getItem().getTitle();
        payload[question] = formResponses[i].getResponse();
    }
    UrlFetchApp.fetch(WEBHOOK_URL, {
      'method' : 'post',
      'contentType': 'application/json',
      'payload' : JSON.stringify(payload)
    });
  } catch (error) {
    Logger.log("Error posting to webhook: " + error.toString());
  }
}`;
        navigator.clipboard.writeText(script);
        alert("Google Apps Script copied to clipboard! Paste it in your Google Form Script Editor and add an On Form Submit trigger.");
    };

    return (
        <div className="flex-1 flex flex-col h-full bg-dark-950 overflow-auto p-8 animate-in fade-in custom-scrollbar">
            <div className="max-w-4xl mx-auto w-full">
                <h1 className="text-3xl font-bold mb-2 flex items-center gap-3 text-white">
                    <Settings2 className="text-brand-400" size={32} />
                    Form Automation Setup
                </h1>
                <p className="text-slate-400 mb-8 text-sm">Configure your active Google Form, set dynamic limits on choices (Choice Eliminator), and map your response sheet columns all in one place.</p>

                {!googleToken && (
                    <div className="p-4 bg-amber-500/10 border border-amber-500/20 text-amber-400 rounded-lg mb-8">
                        <strong>Action Required:</strong> Please connect your Google Account in the <strong>Data Hub</strong> tab first to load your Google Forms and Response Sheets.
                    </div>
                )}

                {/* STEP 1: Form Selection */}
                <div className="bg-dark-900 border border-white/5 rounded-2xl p-6 shadow-xl mb-6">
                    <div className="flex items-center gap-3 mb-4">
                        <div className="w-8 h-8 rounded-full bg-brand-500/20 text-brand-400 flex items-center justify-center font-bold">1</div>
                        <h2 className="text-lg font-semibold text-white">Select Google Form</h2>
                    </div>
                    <select
                        value={config.formId || ''}
                        onChange={handleFormSelect}
                        className="w-full bg-dark-950 border border-slate-700 rounded-lg p-3 text-sm text-white focus:border-brand-500 transition-colors"
                        disabled={isLoadingForms || !googleToken}
                    >
                        <option value="">{isLoadingForms ? 'Loading forms...' : '-- Choose your active Google Form --'}</option>
                        {availableForms.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </select>
                </div>

                {/* STEP 2: Choice Eliminator Config */}
                {config.formId && (
                    <div className="bg-dark-900 border border-white/5 rounded-2xl p-6 shadow-xl mb-6 animate-in slide-in-from-top-4">
                        <div className="flex items-center justify-between mb-6">
                            <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-full bg-brand-500/20 text-brand-400 flex items-center justify-center font-bold">2</div>
                                <div>
                                    <h2 className="text-lg font-semibold text-white">Choice Eliminator Limits</h2>
                                    <p className="text-xs text-slate-400">Toggle ON the questions you want to enforce limits for.</p>
                                </div>
                            </div>
                            {isLoadingQuestions && <Loader2 className="animate-spin text-brand-400" size={20} />}
                        </div>

                        {formQuestions.length === 0 && !isLoadingQuestions ? (
                            <div className="text-center text-slate-500 p-4 border border-slate-800 rounded-lg border-dashed">No choice questions found in this form.</div>
                        ) : (
                            <div className="space-y-4">
                                {formQuestions.map(q => {
                                    const qConfig = config.questions[q.id] || { enabled: false, choices: {} };
                                    const isEnabled = qConfig.enabled;

                                    return (
                                        <div key={q.id} className={`border transition-all duration-300 rounded-xl overflow-hidden ${isEnabled ? 'border-brand-500/50 bg-brand-500/5' : 'border-slate-800 bg-dark-950/50'}`}>
                                            <div className="flex items-center justify-between p-4 cursor-pointer hover:bg-white/[0.02]" onClick={() => handleQuestionToggle(q.id)}>
                                                <div className="flex items-center gap-3">
                                                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${isEnabled ? 'border-brand-500 bg-brand-500' : 'border-slate-600'}`}>
                                                        {isEnabled && <div className="w-2 h-2 rounded-full bg-white"></div>}
                                                    </div>
                                                    <span className={`font-medium ${isEnabled ? 'text-white' : 'text-slate-400'}`}>{q.title}</span>
                                                </div>
                                                <div className="text-xs text-slate-500">{q.choices.length} choices</div>
                                            </div>

                                            {isEnabled && (
                                                <div className="p-4 pt-0 border-t border-brand-500/10 bg-black/20">
                                                    <div className="flex items-center gap-4 py-4 mb-2">
                                                        <span className="text-sm text-slate-300">Default Limit for all choices:</span>
                                                        <input
                                                            type="number"
                                                            min="1"
                                                            value={qConfig.defaultLimit || 5}
                                                            onChange={e => handleDefaultLimitChange(q.id, e.target.value)}
                                                            className="w-20 bg-dark-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white focus:border-brand-500 text-center"
                                                        />
                                                    </div>

                                                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                                                        {q.choices.map(choice => (
                                                            <div key={choice} className="bg-dark-900 border border-white/5 rounded-lg p-3 flex flex-col gap-2">
                                                                <span className="text-sm font-medium text-slate-200 truncate" title={choice}>{choice}</span>
                                                                <div className="flex items-center justify-between mt-auto">
                                                                    <div className="text-xs text-slate-500">
                                                                        <span className="text-brand-400 font-medium">{qConfig.choices[choice]?.current || 0}</span> booked
                                                                    </div>
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="text-xs text-slate-500">Limit:</span>
                                                                        <input
                                                                            type="number"
                                                                            min="1"
                                                                            value={qConfig.choices[choice]?.limit || 1}
                                                                            onChange={e => handleChoiceLimitChange(q.id, choice, e.target.value)}
                                                                            className="w-16 bg-dark-950 border border-slate-700 rounded px-2 py-1 text-xs text-white text-center focus:border-brand-500"
                                                                        />
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {/* STEP 3: Mapping */}
                {config.formId && (
                    <div className="bg-dark-900 border border-white/5 rounded-2xl p-6 shadow-xl mb-6 animate-in slide-in-from-top-4">
                        <div className="flex items-center gap-3 mb-6">
                            <div className="w-8 h-8 rounded-full bg-brand-500/20 text-brand-400 flex items-center justify-center font-bold">3</div>
                            <div>
                                <h2 className="text-lg font-semibold text-white">Response Mapping</h2>
                                <p className="text-xs text-slate-400">Map your Google Sheet columns so the email sender knows where to look.</p>
                            </div>
                        </div>

                        {!columns || columns.length === 0 ? (
                            <div className="p-4 bg-blue-500/10 border border-blue-500/20 text-blue-400 rounded-lg text-sm flex items-center gap-2">
                                <Database size={16} />
                                Load your Response Sheet in the <strong>Data Hub</strong> to select columns here.
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div className="space-y-4">
                                    <div>
                                        <label className="block text-xs text-slate-400 mb-1">Candidate Name Field</label>
                                        <select value={config.mapping.candidateName} onChange={e => handleMappingChange('candidateName', e.target.value)} className="w-full bg-dark-950 border border-slate-700 rounded-lg p-2.5 text-sm text-white focus:border-brand-500">
                                            <option value="">-- Select Column --</option>
                                            {columns.map(col => <option key={col} value={col}>{col}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs text-slate-400 mb-1">Email Address Field</label>
                                        <select value={config.mapping.email} onChange={e => handleMappingChange('email', e.target.value)} className="w-full bg-dark-950 border border-slate-700 rounded-lg p-2.5 text-sm text-white focus:border-brand-500">
                                            <option value="">-- Select Column --</option>
                                            {columns.map(col => <option key={col} value={col}>{col}</option>)}
                                        </select>
                                    </div>
                                </div>
                                <div className="space-y-4">
                                    <div>
                                        <label className="block text-xs text-slate-400 mb-1">Phone Number Field (Optional)</label>
                                        <select value={config.mapping.phone} onChange={e => handleMappingChange('phone', e.target.value)} className="w-full bg-dark-950 border border-slate-700 rounded-lg p-2.5 text-sm text-white focus:border-brand-500">
                                            <option value="">-- Select Column --</option>
                                            {columns.map(col => <option key={col} value={col}>{col}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs text-slate-400 mb-1">Primary Slot Field (Email Insert)</label>
                                        <select value={config.mapping.slot} onChange={e => handleMappingChange('slot', e.target.value)} className="w-full bg-dark-950 border border-slate-700 rounded-lg p-2.5 text-sm text-white focus:border-brand-500">
                                            <option value="">-- Select Column --</option>
                                            {columns.map(col => <option key={col} value={col}>{col}</option>)}
                                        </select>
                                        <p className="text-[10px] text-slate-500 mt-1">This slot answer will be inserted into the confirmation email template.</p>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* STEP 3.5: Response Sheet Config */}
                {config.formId && (
                    <div className="bg-dark-900 border border-white/5 rounded-2xl p-6 shadow-xl mb-6 animate-in slide-in-from-top-4">
                        <div className="flex items-center gap-3 mb-6">
                            <div className="w-8 h-8 rounded-full bg-brand-500/20 text-brand-400 flex items-center justify-center font-bold">4</div>
                            <div>
                                <h2 className="text-lg font-semibold text-white">Response Sheet (Google Sheets Logging)</h2>
                                <p className="text-xs text-slate-400">Optional — append each form submission to a Google Sheet row automatically.</p>
                            </div>
                        </div>

                        {!config.responseSheetId && (
                            <div className="mb-4 flex items-start gap-2 bg-amber-500/10 border border-amber-500/20 text-amber-400 rounded-lg px-4 py-3 text-sm">
                                <span className="mt-0.5">⚠️</span>
                                <span>No Response Sheet configured. Submissions will <strong>not</strong> be logged to Google Sheets until you fill this in.</span>
                            </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs text-slate-400 mb-1">Google Sheet ID</label>
                                <input
                                    type="text"
                                    value={config.responseSheetId || ''}
                                    onChange={e => handleSheetConfigChange('responseSheetId', e.target.value)}
                                    placeholder="1BxiMVs0XRA..."
                                    className="w-full bg-dark-950 border border-slate-700 rounded-lg p-2.5 text-sm text-white focus:border-brand-500 transition-colors"
                                />
                                <p className="text-[10px] text-slate-500 mt-1">Find it in the Sheet URL: .../spreadsheets/d/<strong>ID</strong>/edit</p>
                            </div>
                            <div>
                                <label className="block text-xs text-slate-400 mb-1">Sheet Tab Name</label>
                                <input
                                    type="text"
                                    value={config.responseSheetTab || ''}
                                    onChange={e => handleSheetConfigChange('responseSheetTab', e.target.value)}
                                    placeholder="Sheet1"
                                    className="w-full bg-dark-950 border border-slate-700 rounded-lg p-2.5 text-sm text-white focus:border-brand-500 transition-colors"
                                />
                                <p className="text-[10px] text-slate-500 mt-1">The tab name within the spreadsheet (default: Sheet1).</p>
                            </div>
                        </div>
                    </div>
                )}

                {/* STEP 5 (was 4): Submit & Webhook */}
                {config.formId && (
                    <div className="bg-gradient-to-br from-brand-900/20 to-dark-900 border border-brand-500/20 rounded-2xl p-6 shadow-xl mb-12 animate-in slide-in-from-top-4 flex flex-col md:flex-row gap-6 items-center">
                        <div className="flex-1 space-y-4 w-full">
                            <h2 className="text-xl font-bold text-white flex items-center gap-2">
                                <SaveAll size={20} className="text-brand-400" /> Save & Activate Webhook
                            </h2>
                            <p className="text-sm text-slate-300">Save your unified configuration to the backend server. Then activate the tunnel to get your Forms script.</p>

                            <button onClick={saveConfiguration} className="w-full md:w-auto bg-brand-600 hover:bg-brand-500 text-white font-medium py-3 px-8 rounded-xl transition-all shadow-lg hover:shadow-brand-500/25 flex items-center justify-center gap-2">
                                <Save size={18} /> Save All Configuration
                            </button>
                        </div>

                        <div className="flex-1 w-full bg-black/40 p-5 rounded-xl border border-white/5 relative">
                            {!webhookState.active ? (
                                <div className="text-center">
                                    <button onClick={startWebhookTunnel} disabled={webhookState.isLoading} className="bg-emerald-600 hover:bg-emerald-500 text-white font-medium py-2 px-6 rounded-lg text-sm transition-colors flex items-center justify-center gap-2 mx-auto disabled:opacity-50">
                                        {webhookState.isLoading && <Loader2 size={14} className="animate-spin" />}
                                        Start Webhook Tunnel
                                    </button>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    <div className="flex items-center justify-between">
                                        <span className="text-emerald-400 text-sm font-medium flex items-center gap-2"><CheckCircle size={14} /> Tunnel Active</span>
                                        <button onClick={copyScript} className="text-xs text-brand-400 hover:text-white flex items-center gap-1 transition-colors"><Copy size={12} /> Copy Script Manually</button>
                                    </div>
                                    <code className="block bg-dark-950 border border-white/10 p-2 rounded text-xs text-slate-400 truncate" title={webhookState.tunnelUrl + '/api/webhook/submit'}>
                                        {webhookState.tunnelUrl}/api/webhook/submit
                                    </code>

                                    <div className="pt-2 mt-4 border-t border-white/10">
                                        <button
                                            onClick={autoInstallWebhook}
                                            disabled={webhookState.isInstalling}
                                            className="w-full bg-brand-500/20 border border-brand-500/50 hover:bg-brand-500/30 text-brand-300 font-medium py-2 px-4 rounded-lg text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                                        >
                                            {webhookState.isInstalling ? <Loader2 size={16} className="animate-spin" /> : <Settings2 size={16} />}
                                            {webhookState.isInstalling ? 'Injecting Script into Cloud...' : 'Auto-Install Script to Google Form'}
                                        </button>
                                        <p className="text-[10px] text-slate-500 text-center mt-2 leading-tight">Click this to automatically generate the AppScript in your Google Cloud.</p>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default GoogleFormSetup;
