import API_BASE from '../api.js';
import React, { useState, useEffect } from 'react';
import { ListFilter, Save } from 'lucide-react';
import axios from 'axios';

const ColumnMapping = ({ googleToken, columns = [] }) => {
    const [mapping, setMapping] = useState({
        candidateName: '',
        email: '',
        phone: '',
        slot: '',
        formId: '',
        questionId: ''
    });

    const [availableForms, setAvailableForms] = useState([]);
    const [isLoadingForms, setIsLoadingForms] = useState(false);
    const [availableQuestions, setAvailableQuestions] = useState([]);
    const [isLoadingQuestions, setIsLoadingQuestions] = useState(false);

    useEffect(() => {
        axios.get(`${API_BASE}/api/mapping`).then(res => {
            setMapping(res.data);
            if (res.data.formId && googleToken) {
                fetchFormQuestions(res.data.formId, googleToken);
            }
        }).catch(console.error);
    }, [googleToken]);

    useEffect(() => {
        if (googleToken) {
            fetchFormsList(googleToken);
        }
    }, [googleToken]);

    const fetchFormsList = async (token) => {
        setIsLoadingForms(true);
        try {
            const res = await axios.get(
                'https://www.googleapis.com/drive/v3/files?q=mimeType="application/vnd.google-apps.form"&orderBy=modifiedTime desc',
                { headers: { Authorization: `Bearer ${token}` } }
            );
            if (res.data && res.data.files) {
                setAvailableForms(res.data.files);
            }
        } catch (err) {
            console.error("Failed to list forms:", err);
        }
        setIsLoadingForms(false);
    };

    const fetchFormQuestions = async (formId, token = googleToken) => {
        if (!formId || !token) return;
        setIsLoadingQuestions(true);
        try {
            const res = await axios.get(
                `https://forms.googleapis.com/v1/forms/${formId}`,
                { headers: { Authorization: `Bearer ${token}` } }
            );
            if (res.data && res.data.items) {
                const choiceQuestions = res.data.items.filter(item =>
                    item.questionItem && item.questionItem.question && item.questionItem.question.choiceQuestion
                );
                setAvailableQuestions(choiceQuestions.map(item => ({
                    id: item.itemId,
                    title: item.title
                })));
            }
        } catch (err) {
            console.error("Failed to fetch questions:", err);
        }
        setIsLoadingQuestions(false);
    };

    const handleFormSelect = async (e) => {
        const formId = e.target.value;
        const newMapping = { ...mapping, formId, questionId: '' };
        setMapping(newMapping);
        fetchFormQuestions(formId);
        try {
            await axios.post(`${API_BASE}/api/mapping`, newMapping);
        } catch (err) { }
    };

    const handleSave = async () => {
        try {
            await axios.post(`${API_BASE}/api/mapping`, mapping);
            alert("Mapping saved!");
        } catch (err) {
            console.error(err);
        }
    };

    return (
        <div className="flex-1 flex flex-col h-full overflow-hidden p-8 animate-in fade-in">
            <h1 className="text-2xl font-bold mb-6 flex items-center gap-2"><ListFilter className="text-brand-400" /> Column Mapping</h1>

            <div className="bg-dark-950 p-6 rounded-xl border border-white/5 shadow-xl max-w-2xl">
                <p className="text-slate-400 mb-6 text-sm">Map the exact Google Form / Sheet column header text to the system fields so the integration engine knows where to find the data. Also define your Form API credentials to enable the Choice Eliminator.</p>

                <h3 className="text-lg font-medium text-white mb-4">1. Choice Eliminator Config</h3>
                {!googleToken ? (
                    <div className="p-4 bg-amber-500/10 border border-amber-500/20 text-amber-400 rounded-lg mb-8 text-sm">
                        Please connect your Google Account in the <strong>Data Hub</strong> tab to automatically fetch and select your Google Forms.
                    </div>
                ) : (
                    <div className="space-y-4 mb-8">
                        <div className="flex items-center gap-4">
                            <div className="w-48 text-sm font-medium text-slate-300">Select Google Form</div>
                            <select
                                value={mapping.formId || ''}
                                onChange={handleFormSelect}
                                className="flex-1 bg-dark-900 border border-white/10 rounded-lg p-2 text-sm text-white focus:border-brand-500"
                                disabled={isLoadingForms}
                            >
                                <option value="">{isLoadingForms ? 'Loading forms...' : '-- Choose a Google Form --'}</option>
                                {availableForms.map(f => (
                                    <option key={f.id} value={f.id}>{f.name}</option>
                                ))}
                            </select>
                        </div>
                        {mapping.formId && (
                            <div className="flex items-center gap-4">
                                <div className="w-48 text-sm font-medium text-slate-300">Slot Question (Choice)</div>
                                <select
                                    value={mapping.questionId || ''}
                                    onChange={async e => {
                                        const newMapping = { ...mapping, questionId: e.target.value };
                                        setMapping(newMapping);
                                        try { await axios.post(`${API_BASE}/api/mapping`, newMapping); } catch (err) { }
                                    }}
                                    className="flex-1 bg-dark-900 border border-white/10 rounded-lg p-2 text-sm text-white focus:border-brand-500"
                                    disabled={isLoadingQuestions}
                                >
                                    <option value="">{isLoadingQuestions ? 'Loading questions...' : '-- Choose the Slot Choice Question --'}</option>
                                    {availableQuestions.map(q => (
                                        <option key={q.id} value={q.id}>{q.title || 'Untitled Question'}</option>
                                    ))}
                                </select>
                            </div>
                        )}
                    </div>
                )}
                <hr className="border-white/5 mb-8" />
                <h3 className="text-lg font-medium text-white mb-4">2. Webhook Column Mapping</h3>

                {!columns || columns.length === 0 ? (
                    <div className="p-4 bg-blue-500/10 border border-blue-500/20 text-blue-400 rounded-lg mb-4 text-sm">
                        Please import a Google Sheet in the <strong>Data Hub</strong> tab first to load your column options here.
                    </div>
                ) : (
                    <div className="space-y-4">
                        <div className="flex items-center gap-4">
                            <div className="w-48 text-sm font-medium text-slate-300">Candidate Name Field</div>
                            <select value={mapping.candidateName} onChange={e => setMapping({ ...mapping, candidateName: e.target.value })} className="flex-1 bg-dark-900 border border-white/10 rounded-lg p-2 text-sm text-white focus:border-brand-500">
                                <option value="">-- Select Column --</option>
                                {columns.map(col => <option key={col} value={col}>{col}</option>)}
                            </select>
                        </div>
                        <div className="flex items-center gap-4">
                            <div className="w-48 text-sm font-medium text-slate-300">Email Address Field</div>
                            <select value={mapping.email} onChange={e => setMapping({ ...mapping, email: e.target.value })} className="flex-1 bg-dark-900 border border-white/10 rounded-lg p-2 text-sm text-white focus:border-brand-500">
                                <option value="">-- Select Column --</option>
                                {columns.map(col => <option key={col} value={col}>{col}</option>)}
                            </select>
                        </div>
                        <div className="flex items-center gap-4">
                            <div className="w-48 text-sm font-medium text-slate-300">Phone Number Field</div>
                            <select value={mapping.phone} onChange={e => setMapping({ ...mapping, phone: e.target.value })} className="flex-1 bg-dark-900 border border-white/10 rounded-lg p-2 text-sm text-white focus:border-brand-500">
                                <option value="">-- Select Column --</option>
                                {columns.map(col => <option key={col} value={col}>{col}</option>)}
                            </select>
                        </div>
                        <div className="flex items-center gap-4">
                            <div className="w-48 text-sm font-medium text-slate-300">Interview Slot Field</div>
                            <select value={mapping.slot} onChange={e => setMapping({ ...mapping, slot: e.target.value })} className="flex-1 bg-dark-900 border border-white/10 rounded-lg p-2 text-sm text-white focus:border-brand-500">
                                <option value="">-- Select Column --</option>
                                {columns.map(col => <option key={col} value={col}>{col}</option>)}
                            </select>
                        </div>
                    </div>
                )}

                <div className="mt-8 pt-6 border-t border-white/5 text-right">
                    <button onClick={handleSave} className="bg-brand-600 hover:bg-brand-500 text-white font-medium py-2 px-6 rounded-lg inline-flex items-center gap-2 transition-colors">
                        <Save size={18} /> Save Mapping
                    </button>
                </div>
            </div>
        </div>
    );
};
export default ColumnMapping;
