import React, { useState, useEffect } from 'react';
import { Calendar, Plus, Trash2, Save, Trash, Download, RefreshCw } from 'lucide-react';
import axios from 'axios';

const SlotManagement = ({ googleToken }) => {
    const [slots, setSlots] = useState([]);
    const [newSlot, setNewSlot] = useState({ name: '', date: '', duration: 30, maxCapacity: 5 });
    const [importedChoices, setImportedChoices] = useState([]);
    const [isImporting, setIsImporting] = useState(false);

    useEffect(() => {
        fetchSlots();
    }, []);

    const handleImportChoices = async () => {
        setIsImporting(true);
        try {
            const res = await axios.get(`http://localhost:3001/api/forms/choices?token=${googleToken || ''}`);
            const defaultDate = new Date().toISOString().split('T')[0];
            setImportedChoices(res.data.choices.map(c => ({
                name: c,
                date: defaultDate,
                duration: 30,
                maxCapacity: 5
            })));
        } catch (err) {
            alert("Error fetching form choices: " + (err.response?.data?.error || err.message));
        }
        setIsImporting(false);
    };

    const handleSaveImported = async () => {
        try {
            for (const choice of importedChoices) {
                if (!choice.date) {
                    alert('All imported slots require a date before saving.');
                    return;
                }
                await axios.post('http://localhost:3001/api/slots', choice);
            }
            setImportedChoices([]);
            fetchSlots();
        } catch (err) {
            alert("Error saving slots: " + err.message);
        }
    };

    const fetchSlots = async () => {
        try {
            const res = await axios.get('http://localhost:3001/api/slots');
            setSlots(res.data);
        } catch (err) {
            console.error(err);
        }
    };

    const handleAddSlot = async () => {
        if (!newSlot.name || !newSlot.date) return alert("Name and Date are required");
        try {
            await axios.post('http://localhost:3001/api/slots', newSlot);
            setNewSlot({ name: '', date: '', duration: 30, maxCapacity: 5 });
            fetchSlots();
        } catch (err) {
            console.error(err);
        }
    };

    const handleDelete = async (id) => {
        try {
            await axios.delete(`http://localhost:3001/api/slots/${id}`);
            fetchSlots();
        } catch (err) {
            console.error(err);
        }
    };

    return (
        <div className="flex-1 flex flex-col h-full overflow-hidden p-8 animate-in fade-in">
            <h1 className="text-2xl font-bold mb-6 flex items-center gap-2"><Calendar className="text-brand-400" /> Slot Management</h1>

            <div className="grid grid-cols-3 gap-8">
                <div className="col-span-1 flex flex-col gap-6">
                    <div className="bg-dark-950 p-6 rounded-xl border border-white/5 shadow-xl">
                        <h2 className="text-lg font-semibold mb-4 text-white">Create New Slot</h2>
                        <div className="space-y-4">
                            <div>
                                <label className="block text-xs text-slate-400 mb-1">Slot Name (e.g. 9:00 AM)</label>
                                <input type="text" value={newSlot.name} onChange={e => setNewSlot({ ...newSlot, name: e.target.value })} className="w-full bg-dark-900 border border-white/10 rounded-lg p-2 text-sm text-white focus:border-brand-500" />
                            </div>
                            <div>
                                <label className="block text-xs text-slate-400 mb-1">Date</label>
                                <input type="date" value={newSlot.date} onChange={e => setNewSlot({ ...newSlot, date: e.target.value })} className="w-full bg-dark-900 border border-white/10 rounded-lg p-2 text-sm text-white focus:border-brand-500" />
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs text-slate-400 mb-1">Duration (min)</label>
                                    <input type="number" value={newSlot.duration} onChange={e => setNewSlot({ ...newSlot, duration: Number(e.target.value) })} className="w-full bg-dark-900 border border-white/10 rounded-lg p-2 text-sm text-white focus:border-brand-500" />
                                </div>
                                <div>
                                    <label className="block text-xs text-slate-400 mb-1">Max Capacity</label>
                                    <input type="number" value={newSlot.maxCapacity} onChange={e => setNewSlot({ ...newSlot, maxCapacity: Number(e.target.value) })} className="w-full bg-dark-900 border border-white/10 rounded-lg p-2 text-sm text-white focus:border-brand-500" />
                                </div>
                            </div>
                            <button onClick={handleAddSlot} className="w-full mt-4 bg-brand-600 hover:bg-brand-500 text-white font-medium py-2 rounded-lg flex items-center justify-center gap-2 transition-colors">
                                <Plus size={18} /> Add Slot
                            </button>
                        </div>
                    </div>

                    <div className="bg-dark-950 p-6 rounded-xl border border-white/5 shadow-xl">
                        <h2 className="text-lg font-semibold mb-2 text-white flex items-center gap-2"><Download size={18} className="text-brand-400" /> Import from Google Form</h2>
                        <p className="text-xs text-slate-400 mb-4">Pull choices mapped in Config and quickly set their capacities.</p>

                        {importedChoices.length === 0 ? (
                            <button onClick={handleImportChoices} disabled={isImporting} className="w-full bg-blue-600 hover:bg-blue-500 text-white font-medium py-2 rounded-lg flex items-center justify-center gap-2 transition-colors disabled:opacity-50">
                                {isImporting ? <RefreshCw className="animate-spin" size={18} /> : <Download size={18} />} Fetch Form Choices
                            </button>
                        ) : (
                            <div className="space-y-3 max-h-[300px] overflow-auto mb-4 custom-scrollbar pr-2">
                                {importedChoices.map((choice, idx) => (
                                    <div key={idx} className="bg-dark-900 p-3 rounded-lg border border-white/5 flex flex-col gap-2">
                                        <div className="text-sm font-medium text-white break-words">{choice.name}</div>
                                        <div className="flex gap-2">
                                            <input type="date" value={choice.date} onChange={e => {
                                                const newC = [...importedChoices];
                                                newC[idx].date = e.target.value;
                                                setImportedChoices(newC);
                                            }} className="w-full bg-dark-950 border border-white/10 rounded-md p-1.5 text-xs text-white focus:border-brand-500" required />
                                            <input type="number" title="Max Capacity" value={choice.maxCapacity} onChange={e => {
                                                const newC = [...importedChoices];
                                                newC[idx].maxCapacity = Number(e.target.value);
                                                setImportedChoices(newC);
                                            }} className="w-20 bg-dark-950 border border-white/10 rounded-md p-1.5 text-xs text-white focus:border-brand-500" />
                                        </div>
                                    </div>
                                ))}
                                <div className="flex gap-2 pt-2">
                                    <button onClick={() => setImportedChoices([])} className="flex-1 bg-dark-800 hover:bg-dark-700 text-white font-medium py-2 rounded-lg text-sm transition-colors">Cancel</button>
                                    <button onClick={handleSaveImported} className="flex-1 bg-brand-600 hover:bg-brand-500 text-white font-medium py-2 rounded-lg text-sm flex items-center justify-center gap-2 transition-colors">
                                        <Save size={16} /> Save All
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                <div className="col-span-2 bg-dark-950 rounded-xl border border-white/5 shadow-xl overflow-hidden flex flex-col">
                    <div className="p-4 border-b border-white/5 bg-dark-900/50">
                        <h2 className="font-semibold text-white">Configured Slots</h2>
                    </div>
                    <div className="flex-1 overflow-auto p-4">
                        <table className="w-full text-left">
                            <thead>
                                <tr className="text-xs text-slate-400 uppercase tracking-wider border-b border-white/5">
                                    <th className="pb-3 px-4">Name</th>
                                    <th className="pb-3 px-4">Date</th>
                                    <th className="pb-3 px-4">Capacity</th>
                                    <th className="pb-3 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {slots.length === 0 ? (
                                    <tr><td colSpan="4" className="text-center py-8 text-slate-500">No slots defined yet.</td></tr>
                                ) : slots.map(slot => (
                                    <tr key={slot.id} className="border-b border-white/5 hover:bg-white/[0.02]">
                                        <td className="py-3 px-4 text-white font-medium">{slot.name}</td>
                                        <td className="py-3 px-4 text-slate-300">{slot.date}</td>
                                        <td className="py-3 px-4">
                                            <span className="bg-dark-800 text-brand-300 px-2 py-1 rounded text-xs">
                                                {slot.currentRegistrations} / {slot.maxCapacity} Booked
                                            </span>
                                        </td>
                                        <td className="py-3 px-4 text-right">
                                            <button onClick={() => handleDelete(slot.id)} className="text-slate-400 hover:text-red-400 p-1">
                                                <Trash size={16} />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    );
};
export default SlotManagement;
