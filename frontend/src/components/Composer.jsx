import React, { useState } from 'react';
import { PenTool, Plus, Eye, Loader2, DownloadCloud, Paperclip, X } from 'lucide-react';
import axios from 'axios';

// Gmail SVG Icon
const GmailIcon = () => (
    <svg viewBox="0 0 24 24" width="16px" height="16px" xmlns="http://www.w3.org/2000/svg">
        <path fill="#EA4335" d="M22 6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v1l10 6 10-6V6z" />
        <path fill="#34A853" d="M22 6v12c0 1.1-.9 2-2 2h-2v-9l4-3V6z" />
        <path fill="#4285F4" d="M2 6v12c0 1.1.9 2 2 2h2v-9L2 8V6z" />
        <path fill="#FBBC05" d="M12 13L2 6v2l10 6 10-6V6l-10 7z" />
    </svg>
);

const Composer = ({ data, columns, emailColumn, emailTemplate, setEmailTemplate, googleToken }) => {
    const [previewIndex, setPreviewIndex] = useState(0);
    const [isLoadingDrafts, setIsLoadingDrafts] = useState(false);
    const [draftsList, setDraftsList] = useState([]);;
    const [selectedDraftId, setSelectedDraftId] = useState('');

    const handleInsertVariable = (col) => {
        const tag = `{{${col}}}`;
        setEmailTemplate(prev => ({ ...prev, body: prev.body + tag }));
    };

    const generatePreview = (text, row) => {
        if (!text || !row) return text;
        let result = text;
        columns.forEach(col => {
            const regex = new RegExp(`{{${col}}}`, 'g');
            result = result.replace(regex, row[col] !== undefined ? row[col] : '');
        });
        return result;
    };

    const decodeBase64URL = (str) => {
        if (!str) return '';
        const base64 = str.replace(/-/g, '+').replace(/_/g, '/');
        // Decode bytes correctly
        return decodeURIComponent(atob(base64).split('').map(function (c) {
            return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
        }).join(''));
    };

    const extractBodyParts = (parts) => {
        let htmlBody = '';
        let plainBody = '';

        if (!parts) return { htmlBody, plainBody };

        for (const part of parts) {
            if (part.mimeType === 'text/html' && part.body && part.body.data) {
                htmlBody = decodeBase64URL(part.body.data);
            } else if (part.mimeType === 'text/plain' && part.body && part.body.data) {
                plainBody = decodeBase64URL(part.body.data);
            } else if (part.parts) {
                const subParts = extractBodyParts(part.parts);
                if (subParts.htmlBody) htmlBody = subParts.htmlBody;
                if (subParts.plainBody) plainBody = subParts.plainBody;
            }
        }
        return { htmlBody, plainBody };
    };

    const handleFileUpload = (e) => {
        const files = Array.from(e.target.files);
        if (!files.length) return;

        const newAttachments = [];

        files.forEach(file => {
            const reader = new FileReader();
            reader.onload = (event) => {
                const base64String = event.target.result.split(',')[1];
                newAttachments.push({
                    filename: file.name,
                    content: base64String,
                    encoding: 'base64',
                    size: file.size
                });

                if (newAttachments.length === files.length) {
                    setEmailTemplate(prev => ({
                        ...prev,
                        attachments: [...(prev.attachments || []), ...newAttachments]
                    }));
                }
            };
            reader.readAsDataURL(file);
        });

        // Reset input
        e.target.value = null;
    };

    const removeAttachment = (index) => {
        setEmailTemplate(prev => {
            const newAttachments = [...(prev.attachments || [])];
            newAttachments.splice(index, 1);
            return { ...prev, attachments: newAttachments };
        });
    };

    const fetchDraftsList = async () => {
        if (!googleToken) return;
        setIsLoadingDrafts(true);
        try {
            // Fetch list of drafts (up to 10)
            const listRes = await axios.get('https://gmail.googleapis.com/gmail/v1/users/me/drafts?maxResults=10', {
                headers: { Authorization: `Bearer ${googleToken}` }
            });

            if (!listRes.data.drafts || listRes.data.drafts.length === 0) {
                alert("No drafts found in your Gmail account.");
                setDraftsList([]);
                setIsLoadingDrafts(false);
                return;
            }

            // To show subjects in dropdown, we need to fetch the snippet overview for each draft
            const draftPromises = listRes.data.drafts.map(async (draft) => {
                const draftData = await axios.get(`https://gmail.googleapis.com/gmail/v1/users/me/drafts/${draft.id}?format=metadata&metadataHeaders=subject`, {
                    headers: { Authorization: `Bearer ${googleToken}` }
                });
                const headers = draftData.data.message.payload.headers;
                const subjectHeader = headers?.find(h => h.name.toLowerCase() === 'subject');
                return { id: draft.id, subject: subjectHeader ? subjectHeader.value : '(No Subject)' };
            });

            const resolvedDrafts = await Promise.all(draftPromises);
            setDraftsList(resolvedDrafts);

        } catch (err) {
            console.error("Gmail API Error:", err);
            alert("Failed to fetch drafts list. Ensure you granted Gmail read permissions when authenticating.");
        }
        setIsLoadingDrafts(false);
    };

    const handleDraftSelection = async (e) => {
        const draftId = e.target.value;
        setSelectedDraftId(draftId);
        if (!draftId) return;

        setIsLoadingDrafts(true);
        try {
            // Fetch literal message content
            const draftRes = await axios.get(`https://gmail.googleapis.com/gmail/v1/users/me/drafts/${draftId}?format=full`, {
                headers: { Authorization: `Bearer ${googleToken}` }
            });

            const message = draftRes.data.message;
            const headers = message.payload.headers;
            const subjectHeader = headers.find(h => h.name.toLowerCase() === 'subject');
            const subject = subjectHeader ? subjectHeader.value : '';

            // Extract Body (handle multipart hierarchies)
            let bodyContent = '';
            if (message.payload.parts) {
                const parts = extractBodyParts(message.payload.parts);
                bodyContent = parts.htmlBody || parts.plainBody;
            } else if (message.payload.body && message.payload.body.data) {
                bodyContent = decodeBase64URL(message.payload.body.data);
            }

            setEmailTemplate({ subject, body: bodyContent });

        } catch (err) {
            console.error("Gmail API Draft Fetch Error:", err);
            alert("Failed to fetch full draft content.");
        }
        setIsLoadingDrafts(false);
    };

    const hasData = data && data.length > 0;
    const previewRow = hasData ? data[previewIndex] : null;

    return (
        <div className="flex-1 flex flex-col h-full bg-dark-900 overflow-hidden">
            <header className="h-16 flex items-center justify-between px-8 border-b border-white/5 bg-dark-900/50 backdrop-blur-sm z-10 shrink-0">
                <h1 className="text-xl font-semibold text-white flex items-center gap-2">
                    <PenTool size={24} className="text-brand-400" />
                    Composer
                </h1>
                <div className="flex gap-2">
                    {googleToken ? (
                        <div className="flex items-center gap-2">
                            {draftsList.length === 0 ? (
                                <button
                                    onClick={fetchDraftsList}
                                    disabled={isLoadingDrafts}
                                    className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-lg text-sm font-medium transition-colors border border-white/10 flex items-center gap-2 disabled:opacity-50"
                                >
                                    {isLoadingDrafts ? <Loader2 size={16} className="animate-spin" /> : <DownloadCloud size={16} />}
                                    {isLoadingDrafts ? 'Fetching...' : 'Show Gmail Drafts'}
                                </button>
                            ) : (
                                <select
                                    value={selectedDraftId}
                                    onChange={handleDraftSelection}
                                    disabled={isLoadingDrafts}
                                    className="bg-dark-950 border border-slate-700 text-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-brand-500 min-w-[200px]"
                                >
                                    <option value="" disabled>-- Select a Template Draft --</option>
                                    {draftsList.map(draft => (
                                        <option key={draft.id} value={draft.id}>
                                            {draft.subject}
                                        </option>
                                    ))}
                                </select>
                            )}
                        </div>
                    ) : (
                        <span className="text-xs text-slate-500 bg-dark-950 px-3 py-1.5 rounded-md border border-white/5 flex items-center gap-2">
                            <GmailIcon /> Connect Google in Data Hub to fetch drafts
                        </span>
                    )}
                </div>
            </header>

            <main className="flex-1 p-6 overflow-hidden flex gap-6">

                {/* Editor Column */}
                <div className="flex-1 flex flex-col gap-4">
                    <div className="bg-dark-950 rounded-xl border border-white/5 flex flex-col flex-1 overflow-hidden shadow-sm hover:border-brand-500/30 transition-colors">
                        <div className="px-4 py-3 border-b border-white/5 bg-dark-900/50 shrink-0 flex items-center justify-between">
                            <h3 className="font-medium text-white text-sm">Email Editor</h3>
                            <div className="flex gap-2">
                                {/* Format toolbar could go here */}
                            </div>
                        </div>

                        <div className="p-4 shrink-0 border-b border-white/5 bg-dark-900/20">
                            <label className="block text-xs font-semibold text-slate-400 uppercase tracking-widest mb-1.5 cursor-pointer">Subject</label>
                            <input
                                type="text"
                                placeholder="Enter email subject... e.g., Welcome {{FirstName}}!"
                                value={emailTemplate.subject}
                                onChange={(e) => setEmailTemplate(prev => ({ ...prev, subject: e.target.value }))}
                                className="w-full bg-transparent border-none text-white text-lg placeholder-slate-600 focus:outline-none focus:ring-0 px-0 py-1"
                            />
                        </div>

                        <div className="flex-1 flex flex-col relative w-full h-full min-h-[300px]">
                            <textarea
                                placeholder="Type your HTML email body here, or fetch a beautiful design from your Gmail drafts!"
                                value={emailTemplate.body}
                                onChange={(e) => setEmailTemplate(prev => ({ ...prev, body: e.target.value }))}
                                className="absolute inset-0 w-full h-full bg-transparent border-none text-slate-300 placeholder-slate-600 focus:outline-none focus:ring-0 p-4 resize-none font-mono text-sm leading-relaxed"
                            />
                        </div>

                        {/* Attachments Section */}
                        <div className="p-4 border-t border-white/5 bg-dark-900/30 shrink-0">
                            <div className="flex items-center justify-between mb-3">
                                <h4 className="text-xs uppercase font-semibold text-slate-500 tracking-wider flex items-center gap-1.5">
                                    <Paperclip size={14} /> Attachments
                                </h4>
                                <label className="cursor-pointer text-xs font-medium text-brand-400 hover:text-brand-300 transition-colors bg-brand-500/10 px-3 py-1.5 rounded-md hover:bg-brand-500/20 border border-brand-500/20">
                                    <input
                                        type="file"
                                        multiple
                                        className="hidden"
                                        onChange={handleFileUpload}
                                    />
                                    Add Files
                                </label>
                            </div>

                            {(emailTemplate.attachments || []).length > 0 ? (
                                <div className="flex flex-wrap gap-2">
                                    {emailTemplate.attachments.map((file, idx) => (
                                        <div key={idx} className="flex items-center gap-2 bg-dark-950 border border-slate-700/50 rounded-lg pr-1 pl-3 py-1 text-sm shadow-sm group">
                                            <Paperclip size={12} className="text-slate-500" />
                                            <span className="text-slate-200 truncate max-w-[150px]" title={file.filename}>{file.filename}</span>
                                            <span className="text-xs text-slate-500">({(file.size / 1024).toFixed(1)}kb)</span>
                                            <button
                                                onClick={() => removeAttachment(idx)}
                                                className="w-6 h-6 rounded flex items-center justify-center text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors opacity-0 group-hover:opacity-100"
                                            >
                                                <X size={14} />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="text-sm text-slate-600 italic">No files attached.</p>
                            )}
                        </div>
                    </div>

                    {/* Variable Injection Footer */}
                    <div className="bg-dark-950 rounded-xl border border-white/5 p-4 flex flex-col gap-3 shrink-0 shadow-sm">
                        <h4 className="text-xs uppercase font-semibold text-slate-500 tracking-wider">Dynamic Variables</h4>
                        {columns.length > 0 ? (
                            <div className="flex flex-wrap gap-2">
                                {columns.map(col => (
                                    <button
                                        key={col}
                                        onClick={() => handleInsertVariable(col)}
                                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-dark-800 border border-slate-700 text-sm text-slate-300 hover:bg-brand-500/10 hover:text-brand-300 hover:border-brand-500/50 transition-colors"
                                    >
                                        <Plus size={14} /> {col}
                                    </button>
                                ))}
                            </div>
                        ) : (
                            <p className="text-sm text-slate-500 italic">Import data in Data Hub to access variables.</p>
                        )}
                    </div>
                </div>

                {/* Live Preview Column */}
                <div className="w-[500px] bg-dark-950 rounded-xl border border-white/5 flex flex-col shadow-sm shrink-0 overflow-hidden">
                    <div className="px-4 py-3 border-b border-white/5 bg-dark-900/50 flex items-center justify-between shrink-0">
                        <h3 className="font-medium text-white text-sm flex items-center gap-2">
                            <Eye size={16} className="text-brand-400" /> Live HTML Preview
                        </h3>
                        {hasData ? (
                            <div className="flex items-center gap-3 text-xs text-slate-400">
                                <span>Row {previewIndex + 1} of {data.length}</span>
                                <div className="flex gap-1">
                                    <button
                                        disabled={previewIndex === 0}
                                        onClick={() => setPreviewIndex(prev => Math.max(0, prev - 1))}
                                        className="w-6 h-6 flex items-center justify-center rounded bg-dark-800 hover:bg-dark-700 disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        &larr;
                                    </button>
                                    <button
                                        disabled={previewIndex === data.length - 1}
                                        onClick={() => setPreviewIndex(prev => Math.min(data.length - 1, prev + 1))}
                                        className="w-6 h-6 flex items-center justify-center rounded bg-dark-800 hover:bg-dark-700 disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        &rarr;
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <span className="text-xs text-amber-500/80 bg-amber-500/10 px-2 py-0.5 rounded">No Data</span>
                        )}
                    </div>

                    <div className="flex-1 bg-white text-slate-900 flex flex-col">
                        {!hasData && (
                            <div className="h-full flex items-center justify-center p-5">
                                <p className="text-slate-400 text-sm text-center">Import dataset for live preview.</p>
                            </div>
                        )}
                        {hasData && (
                            <div className="flex flex-col h-full">
                                <div className="border-b border-slate-200 p-4 shrink-0 bg-slate-50">
                                    <p className="text-sm text-slate-500 mb-1">To: <span className="font-semibold text-slate-800">{emailColumn ? previewRow[emailColumn] : '<Unmapped Email Column>'}</span></p>
                                    <p className="text-sm text-slate-500">Subject: <span className="font-bold text-slate-900">{generatePreview(emailTemplate.subject, previewRow) || '(No Subject)'}</span></p>
                                </div>
                                <div className="flex-1 relative w-full h-full bg-white">
                                    <iframe
                                        title="Live Email Preview"
                                        srcDoc={generatePreview(emailTemplate.body, previewRow) || '<p style="color:#888;font-family:sans-serif;text-align:center;padding:2rem;">Template Body Empty</p>'}
                                        className="absolute inset-0 w-full h-full border-none pointer-events-none"
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </main>
        </div>
    );
};

export default Composer;
