import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { LayoutDashboard, Database, PenTool, Settings, Send, Calendar, Users, ListFilter } from 'lucide-react';

const Sidebar = () => {
    const [isExpanded, setIsExpanded] = useState(true);

    const navItems = [
        { path: '/dashboard', label: 'Campaign Dashboard', icon: LayoutDashboard },
        { path: '/data-hub', label: 'Data Hub', icon: Database },
        { path: '/composer', label: 'Composer', icon: PenTool },
        { path: '/config', label: 'Configuration', icon: Settings },
        { path: '/interview-dashboard', label: 'Interview Space', icon: Users },
        { path: '/slot-management', label: 'Slot Management', icon: Calendar },
        { path: '/form-setup', label: 'Form Automation', icon: ListFilter },
    ];

    return (
        <aside
            className={`${isExpanded ? 'w-64' : 'w-20'} transition-all duration-300 ease-in-out bg-dark-950 flex flex-col h-full relative z-10 flex-shrink-0`}
        >
            <div className="h-16 flex items-center justify-center px-4 border-b border-white/5">
                <div className={`flex items-center gap-3 w-full ${!isExpanded && 'justify-center'}`}>
                    <div className="w-8 h-8 rounded-lg bg-brand-600 flex items-center justify-center shrink-0 shadow-lg shadow-brand-500/20">
                        <Send size={18} className="text-white ml-0.5" />
                    </div>
                    {isExpanded && <span className="font-semibold text-lg tracking-tight text-white whitespace-nowrap overflow-hidden">SMTP Suite</span>}
                </div>
            </div>

            <nav className="flex-1 py-6 px-3 flex flex-col gap-2 overflow-y-auto overflow-x-hidden">
                {navItems.map((item) => {
                    const Icon = item.icon;
                    return (
                        <NavLink
                            key={item.path}
                            to={item.path}
                            className={({ isActive }) =>
                                `flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200 group relative ${isActive
                                    ? 'bg-brand-600/10 text-brand-400'
                                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                                }`
                            }
                            title={!isExpanded ? item.label : undefined}
                        >
                            {({ isActive }) => (
                                <>
                                    <Icon size={20} className={`shrink-0 transition-colors ${isActive ? 'text-brand-400' : 'group-hover:text-slate-200'}`} />
                                    {isExpanded && <span className="font-medium whitespace-nowrap">{item.label}</span>}
                                    {isActive && (
                                        <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-8 bg-brand-500 rounded-r-full" />
                                    )}
                                </>
                            )}
                        </NavLink>
                    );
                })}
            </nav>

            <div className="p-4 border-t border-white/5 flex flex-col gap-2">
                <button
                    onClick={() => setIsExpanded(!isExpanded)}
                    className="w-full flex items-center justify-center p-2 rounded-lg text-slate-500 hover:bg-white/5 hover:text-slate-300 transition-colors"
                    title={isExpanded ? 'Collapse Sidebar' : 'Expand Sidebar'}
                >
                    <span className="text-[10px] uppercase font-bold tracking-widest">
                        {isExpanded ? 'Collapse' : 'Expand'}
                    </span>
                </button>
            </div>
        </aside>
    );
};

export default Sidebar;
