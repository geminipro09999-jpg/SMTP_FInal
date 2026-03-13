import React, { useState, useCallback } from 'react';
import * as XLSX from 'xlsx';
import { useGoogleLogin } from '@react-oauth/google';
import axios from 'axios';
import { UploadCloud, FileSpreadsheet, Trash2, Mail, CheckCircle, Database } from 'lucide-react';

// Google Sheets SVG Icon
const GoogleSheetsIcon = () => (
    <svg viewBox="0 0 48 48" width="20px" height="20px" xmlns="http://www.w3.org/2000/svg">
        <path fill="#4CAF50" d="M41,10H25v28h16c0.553,0,1-0.447,1-1V11C42,10.447,41.553,10,41,10z" />
        <path fill="#388E3C" d="M32 15H39V18H32zM32 25H39V28H32zM32 30H39V33H32zM32 20H39V23H32zM25 15H30V18H25zM25 25H30V28H25zM25 30H30V33H25zM25 20H30V23H25z" />
        <path fill="#2E7D32" d="M27,42L6,38.2V9.8L27,6V42z" />
        <path fill="#1B5E20" d="M19 13v22l-8-2-1-18L19 13" />
    </svg>
);

const DataHub = ({ data, setData, columns, setColumns, emailColumn, setEmailColumn, googleToken, setGoogleToken, setSheetDetails }) => {
    const [isDragging, setIsDragging] = useState(false);
    const [sheetIdInput, setSheetIdInput] = useState('');
    const [sheetTabInput, setSheetTabInput] = useState('');
    const [isLoadingSheet, setIsLoadingSheet] = useState(false);

    // New states for sheet listing
    const [availableSheets, setAvailableSheets] = useState([]);
    const [isLoadingList, setIsLoadingList] = useState(false);

    // -- LOCAL FILE DRAG & DROP --
    const handleDragOver = (e) => { e.preventDefault(); setIsDragging(true); };
    const handleDragLeave = (e) => { e.preventDefault(); setIsDragging(false); };

    const parseExcelToState = (ws) => {
        const parsedData = XLSX.utils.sheet_to_json(ws);
        if (parsedData.length > 0) {
            const cols = Object.keys(parsedData[0]);
            setColumns(cols);

            const likelyEmailCol = cols.find(c => c.toLowerCase().includes('email'));
            if (likelyEmailCol) setEmailColumn(likelyEmailCol);

            setData(parsedData);
        }
    };

    const processFile = (file) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const ab = e.target.result;
            const wb = XLSX.read(ab, { type: 'array' });
            parseExcelToState(wb.Sheets[wb.SheetNames[0]]);
        };
        reader.readAsArrayBuffer(file);
    };

    const handleDrop = useCallback((e) => {
        e.preventDefault(); setIsDragging(false);
        if (e.dataTransfer.files.length > 0) processFile(e.dataTransfer.files[0]);
    }, []);

    const handleFileInput = (e) => {
        if (e.target.files.length > 0) processFile(e.target.files[0]);
    };

    const clearData = () => {
        setData([]); setColumns([]); setEmailColumn('');
    };

    const fetchSheetList = useCallback(async (token) => {
        setIsLoadingList(true);
        try {
            const res = await axios.get(
                'https://www.googleapis.com/drive/v3/files?q=mimeType="application/vnd.google-apps.spreadsheet"&orderBy=modifiedTime desc',
                { headers: { Authorization: `Bearer ${token}` } }
            );
            if (res.data && res.data.files) {
                setAvailableSheets(res.data.files);
            }
        } catch (err) {
            console.error("Failed to list sheets:", err);
        }
        setIsLoadingList(false);
    }, []);

    // -- GOOGLE SHEETS INTEGRATION --
    const loginGoogle = useGoogleLogin({
        onSuccess: (codeResponse) => {
            setGoogleToken(codeResponse.access_token);
            fetchSheetList(codeResponse.access_token);
        },
        scope: 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/script.projects https://www.googleapis.com/auth/forms.body',
    });

    const [availableTabs, setAvailableTabs] = useState([]);
    const [isLoadingTabs, setIsLoadingTabs] = useState(false);

    const fetchSheetTabs = async (spreadsheetId) => {
        if (!spreadsheetId || spreadsheetId === 'custom' || !googleToken) {
            setAvailableTabs([]);
            return;
        }
        setIsLoadingTabs(true);
        const extractSpreadsheetId = (urlOrId) => {
            const match = urlOrId.match(/\/d\/([a-zA-Z0-9-_]+)/);
            return match ? match[1] : urlOrId;
        };
        const parsedId = extractSpreadsheetId(spreadsheetId);
        try {
            const res = await axios.get(
                `https://sheets.googleapis.com/v4/spreadsheets/${parsedId}?includeGridData=false`,
                { headers: { Authorization: `Bearer ${googleToken}` } }
            );
            if (res.data && res.data.sheets) {
                const tabs = res.data.sheets.map(s => s.properties.title);
                setAvailableTabs(tabs);
                if (tabs.length > 0) {
                    setSheetTabInput(tabs[0]);
                    // fetchGoogleSheet(parsedId, tabs[0]); // Don't auto-fetch on sheet select
                } else {
                    setSheetTabInput('');
                }
            }
        } catch (err) {
            console.error("Failed to fetch tabs:", err);
            setAvailableTabs([]);
        }
        setIsLoadingTabs(false);
    };

    const handleSheetIdChange = (e) => {
        const val = e.target.value;
        setSheetIdInput(val);
        fetchSheetTabs(val);
    };

    const handleTabChange = (e) => {
        const val = e.target.value;
        setSheetTabInput(val);
        if (val) {
            fetchGoogleSheet(sheetIdInput, val);
        }
    };

    const fetchGoogleSheet = async (overrideId = null, overrideTab = null) => {
        const idToFetch = overrideId !== null ? overrideId : sheetIdInput;
        const tabToFetch = overrideTab !== null ? overrideTab : sheetTabInput;

        if (!idToFetch || !googleToken) return;
        setIsLoadingSheet(true);
        const extractSpreadsheetId = (urlOrId) => {
            const match = urlOrId.match(/\/d\/([a-zA-Z0-9-_]+)/);
            return match ? match[1] : urlOrId;
        };

        const parsedSheetId = extractSpreadsheetId(idToFetch);

        try {
            // Encode the range to handle spaces in tab names, e.g., 'Sheet1' or 'My Tab!A1:Z'
            const range = tabToFetch ? `'${tabToFetch}'` : 'A1:Z';
            const encodedRange = encodeURIComponent(range);
            const res = await axios.get(
                `https://sheets.googleapis.com/v4/spreadsheets/${parsedSheetId}/values/${encodedRange}`,
                { headers: { Authorization: `Bearer ${googleToken}` } }
            );

            const rows = res.data.values;
            if (rows && rows.length > 1) {
                const headers = rows[0];
                const jsonData = rows.slice(1).map(row => {
                    const obj = {};
                    headers.forEach((h, i) => { obj[h] = row[i] || ''; });
                    return obj;
                });

                setColumns(headers);
                const likelyEmailCol = headers.find(c => c.toLowerCase().includes('email'));
                if (likelyEmailCol) setEmailColumn(likelyEmailCol);
                setData(jsonData);
                setSheetDetails({ id: parsedSheetId, tab: tabToFetch });
            } else {
                alert("Sheet is empty or missing headers.");
            }
        } catch (err) {
            console.error("Google Sheets API Error:", err);
            const status = err.response?.status ? ` (${err.response.status})` : '';
            const apiMsg = err.response?.data?.error?.message;
            if (apiMsg) {
                alert(`Google Sheets API Error${status}: ${apiMsg}`);
            } else {
                alert("Failed to fetch Google Sheet. Check the ID, Tab Name, and permissions.");
            }
        }
        setIsLoadingSheet(false);
    };

    return (
        <div className="flex-1 flex flex-col h-full bg-dark-900 overflow-hidden">
            <header className="h-16 flex items-center justify-between px-8 border-b border-white/5 bg-dark-900/50 backdrop-blur-sm z-10 shrink-0">
                <h1 className="text-xl font-semibold text-white flex items-center gap-2">
                    <Database size={24} className="text-brand-400" />
                    Data Hub
                </h1>
                <div className="flex gap-3">
                    {!googleToken ? (
                        <button onClick={() => loginGoogle()} className="flex items-center gap-2 px-4 py-1.5 text-sm rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors border border-white/10">
                            <GoogleSheetsIcon /> Connect Google Account
                        </button>
                    ) : (
                        <span className="flex items-center gap-2 px-3 py-1.5 text-sm rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            <CheckCircle size={16} /> Google Connected
                        </span>
                    )}
                    {data.length > 0 && (
                        <button onClick={clearData} className="flex items-center gap-2 px-3 py-1.5 text-sm rounded-lg bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-colors">
                            <Trash2 size={16} /> Clear Data
                        </button>
                    )}
                </div>
            </header>

            <main className="flex-1 p-8 overflow-auto flex flex-col gap-6 relative">
                {!data.length ? (
                    <div className="max-w-5xl mx-auto w-full flex-1 flex flex-col lg:flex-row gap-6 items-center justify-center">

                        {/* Local File Dropzone */}
                        <div
                            onDragOver={handleDragOver}
                            onDragLeave={handleDragLeave}
                            onDrop={handleDrop}
                            className={`flex-1 w-full max-w-lg border-2 border-dashed rounded-2xl p-10 flex flex-col items-center justify-center text-center transition-all duration-200 h-96
                                ${isDragging ? 'border-brand-500 bg-brand-500/5 scale-[1.02]' : 'border-slate-700 hover:border-slate-500 bg-white/[0.02]'}
                            `}
                        >
                            <div className="w-16 h-16 rounded-full bg-slate-800 flex items-center justify-center mb-6 shadow-inner">
                                <UploadCloud size={32} className="text-brand-400" />
                            </div>
                            <h3 className="text-xl font-medium text-white mb-2">Import Local File</h3>
                            <p className="text-slate-400 mb-8 px-4 text-sm">
                                Drag & drop your .xlsx, .xls, or .csv files to use as the base for this campaign.
                            </p>

                            <label className="cursor-pointer bg-brand-600 hover:bg-brand-500 text-white px-6 py-2.5 rounded-lg font-medium transition-colors shadow-lg shadow-brand-500/20 flex items-center gap-2">
                                <FileSpreadsheet size={18} />
                                Browse local files
                                <input type="file" className="hidden" accept=".xlsx, .xls, .csv" onChange={handleFileInput} />
                            </label>
                        </div>

                        <div className="text-slate-600 font-bold">OR</div>

                        {/* Google Sheets Importer */}
                        <div className="flex-1 w-full max-w-lg border border-slate-700 rounded-2xl p-10 flex flex-col justify-center bg-white/[0.02] h-96 shadow-xl">
                            <div className="flex items-center gap-3 mb-6">
                                <GoogleSheetsIcon />
                                <h3 className="text-xl font-medium text-white">Import Google Sheet</h3>
                            </div>

                            {!googleToken ? (
                                <div className="flex-1 flex flex-col items-center justify-center text-center">
                                    <p className="text-slate-400 mb-6 text-sm">You must connect your Google Account to pull directly from Google Sheets.</p>
                                    <button onClick={() => loginGoogle()} className="bg-white/10 hover:bg-white/20 text-white px-6 py-2.5 rounded-lg font-medium transition-colors border border-white/10">
                                        Sign in with Google
                                    </button>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    <div>
                                        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1 block">Select Spreadsheet</label>
                                        <select
                                            value={sheetIdInput}
                                            onChange={handleSheetIdChange}
                                            className="w-full bg-dark-900 border border-slate-700 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-brand-500 mb-2"
                                            disabled={isLoadingList}
                                        >
                                            <option value="">-- Choose a Spreadsheet --</option>
                                            {availableSheets.map(sheet => (
                                                <option key={sheet.id} value={sheet.id}>
                                                    {sheet.name}
                                                </option>
                                            ))}
                                            <option value="custom">-- Or Enter Custom ID --</option>
                                        </select>

                                        {(!sheetIdInput || sheetIdInput === 'custom') && (
                                            <input
                                                type="text"
                                                value={sheetIdInput === 'custom' ? '' : sheetIdInput}
                                                onChange={(e) => setSheetIdInput(e.target.value)}
                                                placeholder="1BxiMVs0XRYNzO3..."
                                                className="w-full bg-dark-900 border border-slate-700 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-brand-500"
                                            />
                                        )}
                                        <p className="text-[10px] text-slate-500 mt-1">Select from your Google Drive, or paste an ID manually.</p>
                                    </div>
                                    <div>
                                        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1 block">Select Tab</label>
                                        {isLoadingTabs ? (
                                            <div className="w-full bg-dark-900 border border-slate-700 text-slate-500 rounded-lg px-3 py-2 text-sm flex items-center justify-center">Loading tabs...</div>
                                        ) : availableTabs.length > 0 ? (
                                            <select
                                                value={sheetTabInput}
                                                onChange={handleTabChange}
                                                className="w-full bg-dark-900 border border-slate-700 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-brand-500"
                                            >
                                                {availableTabs.map(tab => (
                                                    <option key={tab} value={tab}>{tab}</option>
                                                ))}
                                            </select>
                                        ) : (
                                            <input
                                                type="text"
                                                value={sheetTabInput}
                                                onChange={(e) => setSheetTabInput(e.target.value)}
                                                placeholder="Sheet1"
                                                className="w-full bg-dark-900 border border-slate-700 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-brand-500"
                                            />
                                        )}
                                    </div>
                                    <button
                                        onClick={fetchGoogleSheet}
                                        disabled={!sheetIdInput || isLoadingSheet}
                                        className="w-full mt-2 bg-[#1B5E20] hover:bg-[#2E7D32] disabled:opacity-50 disabled:cursor-not-allowed text-white px-4 py-2.5 rounded-lg font-medium transition-colors shadow-lg flex items-center justify-center gap-2"
                                    >
                                        {isLoadingSheet ? 'Loading Data...' : 'Fetch Sheet Data'}
                                    </button>
                                </div>
                            )}
                        </div>

                    </div>
                ) : (
                    <div className="flex flex-col h-full gap-6 animate-in slide-in-from-bottom-4 duration-500">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 shrink-0">
                            {/* Stats Cards (Same as before) */}
                            <div className="bg-dark-950 p-5 rounded-xl border border-white/5 flex items-start gap-4 shadow-sm">
                                <div className="p-3 bg-brand-500/10 text-brand-400 rounded-lg">
                                    <FileSpreadsheet size={24} />
                                </div>
                                <div>
                                    <p className="text-sm tracking-wide text-slate-400 font-medium mb-1">Total Records</p>
                                    <p className="text-2xl font-bold text-white">{data.length}</p>
                                </div>
                            </div>
                            <div className="bg-dark-950 p-5 rounded-xl border border-white/5 flex items-start gap-4 shadow-sm">
                                <div className="p-3 bg-emerald-500/10 text-emerald-400 rounded-lg">
                                    <Mail size={24} />
                                </div>
                                <div>
                                    <p className="text-sm tracking-wide text-slate-400 font-medium mb-1">Email Column</p>
                                    {emailColumn ? (
                                        <div className="flex items-center gap-2">
                                            <p className="text-lg font-semibold text-white">{emailColumn}</p>
                                            <CheckCircle size={16} className="text-emerald-500" />
                                        </div>
                                    ) : (
                                        <p className="text-sm text-amber-400">Not detected.</p>
                                    )}
                                </div>
                            </div>
                            <div className="bg-dark-950 p-5 rounded-xl border border-white/5 flex flex-col justify-center shadow-sm">
                                <label className="text-sm text-slate-400 mb-2 font-medium">Map Email Column manually</label>
                                <select
                                    value={emailColumn}
                                    onChange={(e) => setEmailColumn(e.target.value)}
                                    className="bg-dark-900 border border-slate-700 text-white rounded-lg px-3 py-2 w-full focus:outline-none focus:border-brand-500 transition-colors"
                                >
                                    <option value="">Select a column...</option>
                                    {columns.map(c => (
                                        <option key={c} value={c}>{c}</option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        {/* Data Table Preview */}
                        <div className="flex-1 bg-dark-950 rounded-xl border border-white/5 overflow-hidden flex flex-col shadow-sm min-h-[300px]">
                            <div className="px-6 py-4 border-b border-white/5 flex items-center justify-between bg-dark-900/50 shrink-0">
                                <h3 className="font-medium text-white">Data Preview</h3>
                                <div className="text-sm text-slate-400">Showing top 50 rows</div>
                            </div>
                            <div className="flex-1 overflow-auto">
                                <table className="w-full text-left border-collapse min-w-max">
                                    <thead>
                                        <tr>
                                            {columns.map(col => (
                                                <th key={col} className={`sticky top-0 bg-dark-900 px-6 py-3 text-sm font-semibold text-slate-300 border-b border-white/5 ${col === emailColumn ? 'bg-brand-900/20 text-brand-300 border-b-brand-500/50 z-10' : 'z-0'}`}>
                                                    {col}
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {data.slice(0, 50).map((row, idx) => (
                                            <tr key={idx} className="hover:bg-white/[0.02] border-b border-white/5 last:border-0 transition-colors">
                                                {columns.map(col => (
                                                    <td key={col} className={`px-6 py-3 text-sm text-slate-300 ${col === emailColumn ? 'text-white font-medium bg-brand-900/5' : ''}`}>
                                                        {row[col] !== undefined && row[col] !== null ? String(row[col]) : ''}
                                                    </td>
                                                ))}
                                            </tr>
                                        ))}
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

export default DataHub;
