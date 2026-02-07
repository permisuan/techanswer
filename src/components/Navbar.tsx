'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

interface NavbarProps {
    user?: {
        name: string;
        role: 'CUSTOMER' | 'EXPERT' | 'ADMIN';
    } | null;
}

export default function Navbar({ user }: NavbarProps) {
    const pathname = usePathname();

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
                    <span>TechAnswer</span>
                </Link>

                {/* Nav Links */}
                <div className="hidden items-center gap-6 md:flex">
                    <Link
                        href="/"
                        className={`text-sm font-medium transition-colors hover:text-blue-600 ${pathname === '/' ? 'text-blue-600' : ''}`}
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

                {/* Auth */}
                <div className="flex items-center gap-3">
                    {user ? (
                        <div className="flex items-center gap-3">
                            <span className="text-sm" style={{ color: 'var(--muted)' }}>
                                {user.name}
                            </span>
                            <Link
                                href="/my-questions"
                                className="rounded-lg px-4 py-2 text-sm font-medium transition-colors"
                                style={{
                                    backgroundColor: 'var(--primary-50)',
                                    color: 'var(--primary-700)'
                                }}
                            >
                                My Questions
                            </Link>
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
                </div>
            </nav>
        </header>
    );
}
