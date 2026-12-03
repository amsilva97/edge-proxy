"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileCode, Settings, ShieldCheck, Scissors, ArrowRightLeft, Users, Server, Layers, CornerDownRight, FolderOpen, Download, PanelLeftClose, PanelLeftOpen, LogOut, type LucideIcon } from "lucide-react";
import { logout } from "@/libs/auth.actions";
import SyncNavItem from "@/components/syncNavItem";
import { sidebarCookie } from "@/libs/sidebar";

interface NavLink {
    label: string;
    href: string;
    icon: LucideIcon;
}

interface NavGroup {
    group: string;
    links: NavLink[];
}

interface NavDivider {
    divider: true;
}

interface NavSync {
    sync: true;
}

const nav: (NavLink | NavGroup | NavDivider | NavSync)[] = [
    {
        group: 'Http',
        links: [
            { label: "Proxies", href: "/http-proxies", icon: ArrowRightLeft },
            { label: "Load Balancers", href: "/http-loadbalancer", icon: Layers },
            { label: "Redirects", href: "/http-redirects", icon: CornerDownRight },
            { label: "Static", href: "/http-static", icon: FolderOpen },
            { label: "Advanced", href: "/http-hosts", icon: FileCode },
        ],
    },
    { divider: true },
    { label: "Snippets", href: "/snippets", icon: Scissors },
    { label: "SSLs", href: "/ssls", icon: ShieldCheck },
    { label: "Roles", href: "/roles", icon: Users },
    { divider: true },
    // { label: "Nginx", href: "/nginx", icon: Server },
    { label: "Import", href: "/import", icon: Download },
    { sync: true },
];

const APP_CONFIG_HREF = "/app-config";

const FOOTER_BTN = "flex items-center justify-center h-9 w-9 rounded-md transition-colors cursor-pointer";
const FOOTER_IDLE = "text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100";

const EXPANDED_W = 200;
const COLLAPSED_W = 52;

function isActive(pathname: string, href: string): boolean {
    return pathname === href || pathname.startsWith(href + "/");
}

function NavItem({ href, label, icon: Icon, collapsed, pathname }: NavLink & { collapsed: boolean; pathname: string }) {
    const active = isActive(pathname, href);
    return (
        <li>
            <Link
                href={href}
                title={collapsed ? label : undefined}
                className={`flex items-center h-9 px-3 w-full text-sm transition-colors cursor-pointer ${active
                        ? "bg-brand/10 text-brand font-medium border-l-2 border-brand"
                        : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 border-l-2 border-transparent"
                    }`}
            >
                <div className="flex items-center justify-center w-5 shrink-0">
                    <Icon size={15} strokeWidth={1.75} />
                </div>
                {!collapsed && (
                    <span className="ml-2 whitespace-nowrap overflow-hidden">{label}</span>
                )}
            </Link>
        </li>
    );
}

export default function NavSidebar({ initialCollapsed }: { initialCollapsed: boolean }) {
    const [collapsed, setCollapsed] = useState(initialCollapsed);
    const toggleCollapsed = () => {
        const next = !collapsed;
        setCollapsed(next);
        document.cookie = sidebarCookie(next);
    };
    const pathname = usePathname();
    const w = collapsed ? COLLAPSED_W : EXPANDED_W;

    return (
        <nav
            className="shrink-0 flex flex-col bg-white border-r border-zinc-200 transition-[width] duration-200 overflow-hidden"
            style={{ width: w }}
        >
            {/* header */}
            <div className="flex items-center h-12 px-3 border-b border-zinc-200 shrink-0">
                <div className="flex items-center justify-center w-7 shrink-0">
                    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" className="text-brand" aria-hidden="true">
                        <polygon points="10,2 18,6.5 18,13.5 10,18 2,13.5 2,6.5" stroke="currentColor" strokeWidth="1.75" />
                        <polygon points="10,6 14,8.5 14,13 10,15 6,13 6,8.5" fill="currentColor" opacity="0.45" />
                    </svg>
                </div>
                {!collapsed && (
                    <span className="ml-2 font-semibold text-sm tracking-tight whitespace-nowrap text-zinc-900">
                        Edge Proxy
                    </span>
                )}
            </div>

            {/* nav links */}
            <ul className="py-3 space-y-0.5 overflow-y-auto">
                {nav.map((item, i) => {
                    if ('group' in item) {
                        return (
                            <li key={item.group}>
                                {!collapsed && (
                                    <span className="block px-3 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-zinc-400 select-none">
                                        {item.group}
                                    </span>
                                )}
                                {collapsed && <div className="mt-2 mb-1 mx-3 border-t border-zinc-200" />}
                                <ul className="space-y-0.5">
                                    {item.links.map(link => (
                                        <NavItem key={link.href} {...link} collapsed={collapsed} pathname={pathname} />
                                    ))}
                                </ul>
                            </li>
                        );
                    }
                    if ('sync' in item) {
                        return <SyncNavItem key="sync" collapsed={collapsed} />;
                    }
                    if ('divider' in item) {
                        return <li key={`divider-${i}`} className="mx-3 my-2 border-t border-zinc-200" />;
                    }
                    return <NavItem key={item.href} {...item} collapsed={collapsed} pathname={pathname} />;
                })}
            </ul>

            {/* spacer */}
            <div className="flex-1" />

            {/* footer: app config, log out, collapse — one row, stacked when collapsed */}
            <div className={`px-2 pb-3 pt-2 shrink-0 flex gap-1 border-t border-zinc-200 ${collapsed ? "flex-col items-center" : "flex-row items-center justify-between"}`}>
                <Link
                    href={APP_CONFIG_HREF}
                    title="App Config"
                    aria-label="App Config"
                    className={`${FOOTER_BTN} ${isActive(pathname, APP_CONFIG_HREF) ? "bg-brand/10 text-brand" : FOOTER_IDLE}`}
                >
                    <Settings size={15} strokeWidth={1.75} />
                </Link>
                <button
                    onClick={() => logout()}
                    title="Log out"
                    aria-label="Log out"
                    className={`${FOOTER_BTN} text-zinc-400 hover:text-red-600 hover:bg-red-50`}
                >
                    <LogOut size={15} strokeWidth={1.75} />
                </button>
                <button
                    onClick={toggleCollapsed}
                    title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                    aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                    className={`${FOOTER_BTN} ${FOOTER_IDLE}`}
                >
                    {collapsed
                        ? <PanelLeftOpen size={15} strokeWidth={1.75} />
                        : <PanelLeftClose size={15} strokeWidth={1.75} />
                    }
                </button>
            </div>
        </nav>
    );
}
