'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { useState } from 'react';

export default function Navbar() {
    const pathname = usePathname();
    const router = useRouter();
    const { user, logout, isLoading } = useAuth();
    const [mobileOpen, setMobileOpen] = useState(false);

    const handleLogout = async () => {
        await logout();
        router.push('/');
    };

    return (
        <header className="sticky top-0 z-50 w-full border-b bg-white/80 backdrop-blur-md dark:bg-slate-900/80" style={{ borderColor: 'var(--border)' }}>
            <nav className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
                {/* Logo */}
                <Link
                    href="/"
                    className="flex items-center gap-2 text-xl font-bold"
                    style={{ color: 'var(--primary-600)' }}
                >
                    <svg className="h-8 w-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M9 17a2 2 0 11-4 0 2 2 0 014 0zM19 17a2 2 0 11-4 0 2 2 0 014 0z" />
                        <path d="M13 16V6a1 1 0 00-1-1H4a1 1 0 00-1 1v10a1 1 0 001 1h1m8-1a1 1 0 01-1 1H9m4-1V8a1 1 0 011-1h2.586a1 1 0 01.707.293l3.414 3.414a1 1 0 01.293.707V16a1 1 0 01-1 1h-1m-6-1a1 1 0 001 1h1M5 17a2 2 0 104 0m-4 0a2 2 0 114 0m6 0a2 2 0 104 0m-4 0a2 2 0 114 0" />
                    </svg>
                    <span>TechsAnswer</span>
                </Link>

                {/* Desktop Nav Links */}
                <div className="hidden items-center gap-6 md:flex">
                    <Link
                        href="/"
                        className={`text-sm font-medium transition-colors hover:text-blue-600`}
                        style={{ color: pathname === '/' ? 'var(--primary-600)' : 'var(--muted)' }}
                    >
                        Home
                    </Link>
                    <Link
                        href="/ask"
                        className={`text-sm font-medium transition-colors hover:text-blue-600`}
                        style={{ color: pathname === '/ask' ? 'var(--primary-600)' : 'var(--muted)' }}
                    >
                        Ask a Question
                    </Link>
                    {user?.role === 'EXPERT' && (
                        <Link
                            href="/expert"
                            className={`text-sm font-medium transition-colors hover:text-blue-600`}
                            style={{ color: pathname.startsWith('/expert') ? 'var(--primary-600)' : 'var(--muted)' }}
                        >
                            Expert Dashboard
                        </Link>
                    )}
                </div>

                {/* Auth / User Menu */}
                <div className="flex items-center gap-3">
                    {isLoading ? (
                        <div className="h-4 w-20 animate-pulse rounded bg-gray-200"></div>
                    ) : user ? (
                        <div className="flex items-center gap-3">
                            <span className="hidden sm:inline text-sm font-medium" style={{ color: 'var(--foreground)' }}>
                                {user.name}
                            </span>
                            {user.role === 'EXPERT' && (
                                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700">
                                    Expert
                                </span>
                            )}
                            {user.role !== 'EXPERT' && (
                                <Link
                                    href="/my-questions"
                                    className="rounded-lg px-3 py-1.5 text-sm font-medium transition-colors"
                                    style={{ backgroundColor: 'var(--primary-50)', color: 'var(--primary-700)' }}
                                >
                                    My Questions
                                </Link>
                            )}
                            <button
                                onClick={handleLogout}
                                className="rounded-lg px-3 py-1.5 text-sm font-medium transition-colors hover:bg-red-50 hover:text-red-600"
                                style={{ color: 'var(--muted)' }}
                            >
                                Sign Out
                            </button>
                        </div>
                    ) : (
                        <>
                            <Link
                                href="/login"
                                className="text-sm font-medium transition-colors"
                                style={{ color: 'var(--muted)' }}
                            >
                                Sign In
                            </Link>
                            <Link
                                href="/ask"
                                className="rounded-lg px-4 py-2 text-sm font-medium text-white transition-all hover:opacity-90"
                                style={{ backgroundColor: 'var(--primary-600)' }}
                            >
                                Ask an Expert
                            </Link>
                        </>
                    )}

                    {/* Mobile menu button */}
                    <button
                        onClick={() => setMobileOpen(!mobileOpen)}
                        className="ml-2 md:hidden rounded-lg p-2"
                        style={{ color: 'var(--muted)' }}
                    >
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            {mobileOpen ? (
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            ) : (
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                            )}
                        </svg>
                    </button>
                </div>
            </nav>

            {/* Mobile menu */}
            {mobileOpen && (
                <div className="md:hidden border-t px-4 pb-4 pt-2" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--card)' }}>
                    <div className="flex flex-col gap-2">
                        <Link href="/" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 text-sm font-medium" style={{ color: 'var(--foreground)' }}>
                            Home
                        </Link>
                        <Link href="/ask" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 text-sm font-medium" style={{ color: 'var(--foreground)' }}>
                            Ask a Question
                        </Link>
                        {user?.role === 'EXPERT' && (
                            <Link href="/expert" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 text-sm font-medium" style={{ color: 'var(--foreground)' }}>
                                Expert Dashboard
                            </Link>
                        )}
                    </div>
                </div>
            )}
        </header>
    );
}
