'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import QuestionCard from '@/components/QuestionCard';

interface Question {
    id: string;
    title: string;
    description: string;
    category: string;
    status: 'PENDING' | 'ANSWERED' | 'CLOSED';
    createdAt: string;
    customer: {
        name: string;
    };
}

export default function ExpertDashboard() {
    const { user, isLoading: authLoading } = useAuth();
    const router = useRouter();
    const [questions, setQuestions] = useState<Question[]>([]);
    const [filter, setFilter] = useState<'all' | 'PENDING' | 'ANSWERED'>('PENDING');
    const [isLoading, setIsLoading] = useState(true);

    // Redirect if not an expert
    useEffect(() => {
        if (!authLoading && (!user || user.role !== 'EXPERT')) {
            router.push('/login');
        }
    }, [user, authLoading, router]);

    useEffect(() => {
        if (!user || user.role !== 'EXPERT') return;

        const fetchQuestions = async () => {
            setIsLoading(true);
            try {
                const url = filter === 'all'
                    ? '/api/questions'
                    : `/api/questions?status=${filter}`;
                const response = await fetch(url);
                const data = await response.json();
                if (Array.isArray(data)) {
                    setQuestions(data);
                } else {
                    setQuestions([]);
                }
            } catch (error) {
                console.error('Error fetching questions:', error);
                setQuestions([]);
            } finally {
                setIsLoading(false);
            }
        };

        fetchQuestions();
    }, [filter, user]);

    if (authLoading || !user || user.role !== 'EXPERT') {
        return (
            <div className="flex min-h-[50vh] items-center justify-center">
                <div className="flex items-center gap-3">
                    <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent"></div>
                    <span style={{ color: 'var(--muted)' }}>Loading...</span>
                </div>
            </div>
        );
    }

    const pendingCount = questions.filter(q => q.status === 'PENDING').length;
    const answeredCount = questions.filter(q => q.status === 'ANSWERED').length;

    return (
        <div className="min-h-screen py-12" style={{ backgroundColor: 'var(--background)' }}>
            <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
                {/* Header */}
                <div className="mb-8">
                    <h1 className="text-3xl font-bold tracking-tight" style={{ color: 'var(--foreground)' }}>
                        Expert Dashboard
                    </h1>
                    <p className="mt-2" style={{ color: 'var(--muted)' }}>
                        Welcome back, {user.name}. View and answer customer questions about MD/HD trucks.
                    </p>
                </div>

                {/* Stats */}
                <div className="mb-8 grid gap-4 sm:grid-cols-3">
                    <div
                        className="rounded-xl border p-5"
                        style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
                    >
                        <p className="text-sm font-medium" style={{ color: 'var(--muted)' }}>Pending Questions</p>
                        <p className="mt-1 text-3xl font-bold text-yellow-600">{pendingCount}</p>
                    </div>
                    <div
                        className="rounded-xl border p-5"
                        style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
                    >
                        <p className="text-sm font-medium" style={{ color: 'var(--muted)' }}>Answered</p>
                        <p className="mt-1 text-3xl font-bold text-green-600">{answeredCount}</p>
                    </div>
                    <div
                        className="rounded-xl border p-5"
                        style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
                    >
                        <p className="text-sm font-medium" style={{ color: 'var(--muted)' }}>Total Questions</p>
                        <p className="mt-1 text-3xl font-bold" style={{ color: 'var(--primary-600)' }}>{questions.length}</p>
                    </div>
                </div>

                {/* Filter Tabs */}
                <div className="mb-6 flex gap-2 border-b" style={{ borderColor: 'var(--border)' }}>
                    {[
                        { value: 'PENDING', label: 'Pending', count: pendingCount },
                        { value: 'ANSWERED', label: 'Answered', count: answeredCount },
                        { value: 'all', label: 'All', count: questions.length },
                    ].map((tab) => (
                        <button
                            key={tab.value}
                            onClick={() => setFilter(tab.value as typeof filter)}
                            className={`px-4 py-3 text-sm font-medium transition-colors border-b-2 -mb-px ${filter === tab.value
                                ? 'border-blue-600 text-blue-600'
                                : 'border-transparent hover:text-blue-600'
                                }`}
                            style={{ color: filter === tab.value ? undefined : 'var(--muted)' }}
                        >
                            {tab.label}
                            <span
                                className={`ml-2 rounded-full px-2 py-0.5 text-xs ${filter === tab.value ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-600'
                                    }`}
                            >
                                {tab.count}
                            </span>
                        </button>
                    ))}
                </div>

                {/* Questions List */}
                {isLoading ? (
                    <div className="flex items-center justify-center py-16">
                        <div className="flex items-center gap-3">
                            <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent"></div>
                            <span style={{ color: 'var(--muted)' }}>Loading questions...</span>
                        </div>
                    </div>
                ) : questions.length === 0 ? (
                    <div
                        className="rounded-xl border-2 border-dashed p-12 text-center"
                        style={{ borderColor: 'var(--border)' }}
                    >
                        <svg
                            className="mx-auto h-12 w-12"
                            style={{ color: 'var(--muted)' }}
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                        >
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                        <h3 className="mt-4 text-lg font-medium" style={{ color: 'var(--foreground)' }}>
                            No questions yet
                        </h3>
                        <p className="mt-2" style={{ color: 'var(--muted)' }}>
                            Questions will appear here when customers submit them.
                        </p>
                    </div>
                ) : (
                    <div className="grid gap-4">
                        {questions.map((question) => (
                            <QuestionCard
                                key={question.id}
                                id={question.id}
                                title={question.title}
                                description={question.description}
                                category={question.category}
                                status={question.status}
                                createdAt={new Date(question.createdAt)}
                                customerName={question.customer.name}
                                isExpertView
                            />
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
