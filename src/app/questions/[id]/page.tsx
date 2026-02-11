'use client';

import { Suspense, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';

interface Answer {
    id: string;
    content: string;
    createdAt: string;
    expert: {
        name: string;
        expertise: string | null;
    };
}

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
    answers: Answer[];
}

const categoryLabels: Record<string, string> = {
    ENGINE: 'Engine',
    TRANSMISSION: 'Transmission',
    ELECTRICAL: 'Electrical',
    BRAKES: 'Brakes',
    SUSPENSION: 'Suspension',
    HVAC: 'HVAC',
    FUEL_SYSTEM: 'Fuel System',
    EXHAUST: 'Exhaust',
    DIAGNOSTICS: 'Diagnostics',
    OTHER: 'Other',
};

const statusStyles = {
    PENDING: { bg: 'bg-yellow-100', text: 'text-yellow-800', label: 'Waiting for Expert' },
    ANSWERED: { bg: 'bg-green-100', text: 'text-green-800', label: 'Answered' },
    CLOSED: { bg: 'bg-gray-100', text: 'text-gray-800', label: 'Closed' },
};

function QuestionDetailContent() {
    const params = useParams();
    const searchParams = useSearchParams();
    const [question, setQuestion] = useState<Question | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');

    const showSuccess = searchParams.get('success') === 'true';

    useEffect(() => {
        const fetchQuestion = async () => {
            try {
                const response = await fetch(`/api/questions/${params.id}`);
                if (!response.ok) throw new Error('Question not found');
                const data = await response.json();
                setQuestion(data);
            } catch {
                setError('Failed to load question');
            } finally {
                setIsLoading(false);
            }
        };

        fetchQuestion();
    }, [params.id]);

    if (isLoading) {
        return (
            <div className="flex min-h-[50vh] items-center justify-center">
                <div className="flex items-center gap-3">
                    <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent"></div>
                    <span style={{ color: 'var(--muted)' }}>Loading question...</span>
                </div>
            </div>
        );
    }

    if (error || !question) {
        return (
            <div className="mx-auto max-w-2xl px-4 py-16 text-center">
                <h1 className="text-2xl font-bold" style={{ color: 'var(--foreground)' }}>Question Not Found</h1>
                <p className="mt-2" style={{ color: 'var(--muted)' }}>{error || 'This question does not exist.'}</p>
                <Link href="/" className="mt-6 inline-block text-blue-600 hover:underline">
                    ← Back to Home
                </Link>
            </div>
        );
    }

    const statusStyle = statusStyles[question.status];

    return (
        <div className="min-h-screen py-12" style={{ backgroundColor: 'var(--background)' }}>
            <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
                {/* Success Message */}
                {showSuccess && (
                    <div className="mb-6 rounded-lg bg-green-50 p-4 text-green-800 animate-fade-in">
                        <div className="flex items-center gap-3">
                            <svg className="h-5 w-5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                            </svg>
                            <div>
                                <p className="font-medium">Question submitted successfully!</p>
                                <p className="text-sm">Our experts will review your question and respond soon.</p>
                            </div>
                        </div>
                    </div>
                )}

                {/* Question Card */}
                <article
                    className="rounded-2xl border p-6 sm:p-8"
                    style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
                >
                    {/* Header */}
                    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
                        <div className="flex flex-wrap items-center gap-2">
                            <span
                                className="rounded-full px-3 py-1 text-sm font-medium"
                                style={{ backgroundColor: 'var(--primary-100)', color: 'var(--primary-700)' }}
                            >
                                {categoryLabels[question.category] || question.category}
                            </span>
                            <span className={`rounded-full px-3 py-1 text-sm font-medium ${statusStyle.bg} ${statusStyle.text}`}>
                                {statusStyle.label}
                            </span>
                        </div>
                        <time
                            className="text-sm"
                            style={{ color: 'var(--muted)' }}
                            dateTime={question.createdAt}
                        >
                            {new Date(question.createdAt).toLocaleDateString('en-US', {
                                month: 'long',
                                day: 'numeric',
                                year: 'numeric',
                                hour: 'numeric',
                                minute: '2-digit',
                            })}
                        </time>
                    </div>

                    {/* Title */}
                    <h1 className="text-2xl font-bold sm:text-3xl" style={{ color: 'var(--foreground)' }}>
                        {question.title}
                    </h1>

                    {/* Description */}
                    <div
                        className="mt-6 whitespace-pre-wrap text-base leading-relaxed"
                        style={{ color: 'var(--foreground)' }}
                    >
                        {question.description}
                    </div>

                    {/* Asked by */}
                    <div className="mt-6 pt-6 border-t" style={{ borderColor: 'var(--border)' }}>
                        <p className="text-sm" style={{ color: 'var(--muted)' }}>
                            Asked by <span className="font-medium">{question.customer.name}</span>
                        </p>
                    </div>
                </article>

                {/* Answers Section */}
                <section className="mt-8">
                    <h2 className="mb-4 text-xl font-semibold" style={{ color: 'var(--foreground)' }}>
                        {question.answers.length > 0 ? 'Expert Answer' : 'Waiting for Expert Response'}
                    </h2>

                    {question.answers.length === 0 ? (
                        <div
                            className="rounded-xl border-2 border-dashed p-8 text-center"
                            style={{ borderColor: 'var(--border)' }}
                        >
                            <div className="mx-auto h-12 w-12 rounded-full bg-yellow-100 flex items-center justify-center">
                                <svg className="h-6 w-6 text-yellow-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                            </div>
                            <h3 className="mt-4 font-medium" style={{ color: 'var(--foreground)' }}>
                                Your question is in the queue
                            </h3>
                            <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>
                                One of our certified mechanics will respond to your question soon.
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-6">
                            {question.answers.map((answer) => (
                                <div
                                    key={answer.id}
                                    className="rounded-xl border p-6"
                                    style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
                                >
                                    {/* Expert Header */}
                                    <div className="mb-4 flex items-center gap-3">
                                        <div
                                            className="flex h-10 w-10 items-center justify-center rounded-full text-sm font-bold text-white"
                                            style={{ backgroundColor: 'var(--primary-600)' }}
                                        >
                                            {answer.expert.name.split(' ').map(n => n[0]).join('').toUpperCase()}
                                        </div>
                                        <div>
                                            <p className="font-medium" style={{ color: 'var(--foreground)' }}>
                                                {answer.expert.name}
                                            </p>
                                            <p className="text-sm" style={{ color: 'var(--muted)' }}>
                                                {answer.expert.expertise || 'Certified Diesel Mechanic'}
                                            </p>
                                        </div>
                                        <span
                                            className="ml-auto rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-700"
                                        >
                                            Verified Expert
                                        </span>
                                    </div>

                                    {/* Answer Content */}
                                    <div
                                        className="whitespace-pre-wrap leading-relaxed"
                                        style={{ color: 'var(--foreground)' }}
                                    >
                                        {answer.content}
                                    </div>

                                    {/* Timestamp */}
                                    <time
                                        className="mt-4 block text-sm"
                                        style={{ color: 'var(--muted)' }}
                                        dateTime={answer.createdAt}
                                    >
                                        Answered {new Date(answer.createdAt).toLocaleDateString('en-US', {
                                            month: 'long',
                                            day: 'numeric',
                                            year: 'numeric',
                                            hour: 'numeric',
                                            minute: '2-digit',
                                        })}
                                    </time>
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                {/* Back Link */}
                <div className="mt-8">
                    <Link
                        href="/"
                        className="inline-flex items-center gap-2 text-sm font-medium transition-colors hover:text-blue-600"
                        style={{ color: 'var(--primary-600)' }}
                    >
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                        </svg>
                        Back to Home
                    </Link>
                </div>
            </div>
        </div>
    );
}

export default function QuestionDetailPage() {
    return (
        <Suspense fallback={
            <div className="flex min-h-[50vh] items-center justify-center">
                <div className="flex items-center gap-3">
                    <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent"></div>
                    <span style={{ color: 'var(--muted)' }}>Loading...</span>
                </div>
            </div>
        }>
            <QuestionDetailContent />
        </Suspense>
    );
}
