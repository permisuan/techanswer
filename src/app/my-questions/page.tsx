'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import QuestionCard from '@/components/QuestionCard';

interface Question {
    id: string;
    title: string;
    description: string;
    category: string;
    status: 'PENDING' | 'ANSWERED' | 'CLOSED';
    createdAt: string;
}

function MyQuestionsContent() {
    const searchParams = useSearchParams();
    const [questions, setQuestions] = useState<Question[]>([]);
    const [isLoading, setIsLoading] = useState(true);

    const email = searchParams.get('email');

    useEffect(() => {
        const fetchQuestions = async () => {
            setIsLoading(true);
            try {
                // For MVP, we fetch all questions
                // In production, this would filter by authenticated user
                const response = await fetch('/api/questions');
                const data = await response.json();
                // Ensure data is an array before setting state
                if (Array.isArray(data)) {
                    setQuestions(data);
                } else {
                    console.error('API returned non-array:', data);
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
    }, []);

    const pendingCount = questions.filter(q => q.status === 'PENDING').length;
    const answeredCount = questions.filter(q => q.status === 'ANSWERED').length;

    return (
        <div className="min-h-screen py-12" style={{ backgroundColor: 'var(--background)' }}>
            <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
                {/* Header */}
                <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <h1 className="text-3xl font-bold tracking-tight" style={{ color: 'var(--foreground)' }}>
                            My Questions
                        </h1>
                        {email && (
                            <p className="mt-1" style={{ color: 'var(--muted)' }}>
                                Viewing questions for {email}
                            </p>
                        )}
                    </div>
                    <Link
                        href="/ask"
                        className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors"
                        style={{ backgroundColor: 'var(--primary-600)' }}
                    >
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                        </svg>
                        Ask New Question
                    </Link>
                </div>

                {/* Stats */}
                <div className="mb-8 grid gap-4 sm:grid-cols-2">
                    <div
                        className="rounded-xl border p-5"
                        style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
                    >
                        <p className="text-sm font-medium" style={{ color: 'var(--muted)' }}>Waiting for Answer</p>
                        <p className="mt-1 text-3xl font-bold text-yellow-600">{pendingCount}</p>
                    </div>
                    <div
                        className="rounded-xl border p-5"
                        style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
                    >
                        <p className="text-sm font-medium" style={{ color: 'var(--muted)' }}>Answered</p>
                        <p className="mt-1 text-3xl font-bold text-green-600">{answeredCount}</p>
                    </div>
                </div>

                {/* Questions List */}
                {isLoading ? (
                    <div className="flex items-center justify-center py-16">
                        <div className="flex items-center gap-3">
                            <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent"></div>
                            <span style={{ color: 'var(--muted)' }}>Loading your questions...</span>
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
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        <h3 className="mt-4 text-lg font-medium" style={{ color: 'var(--foreground)' }}>
                            No questions yet
                        </h3>
                        <p className="mt-2" style={{ color: 'var(--muted)' }}>
                            Ask your first question to get expert help with your truck issue.
                        </p>
                        <Link
                            href="/ask"
                            className="mt-6 inline-flex items-center gap-2 rounded-lg px-6 py-3 text-sm font-medium text-white transition-colors"
                            style={{ backgroundColor: 'var(--primary-600)' }}
                        >
                            Ask Your First Question
                        </Link>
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
                            />
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

export default function MyQuestionsPage() {
    return (
        <Suspense fallback={
            <div className="min-h-screen py-12 flex items-center justify-center" style={{ backgroundColor: 'var(--background)' }}>
                <div className="flex items-center gap-3">
                    <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent"></div>
                    <span style={{ color: 'var(--muted)' }}>Loading...</span>
                </div>
            </div>
        }>
            <MyQuestionsContent />
        </Suspense>
    );
}
