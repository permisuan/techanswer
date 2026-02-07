'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import Button from '@/components/Button';
import Textarea from '@/components/Textarea';

interface Question {
    id: string;
    title: string;
    description: string;
    category: string;
    status: 'PENDING' | 'ANSWERED' | 'CLOSED';
    createdAt: string;
    customer: {
        name: string;
        email: string;
    };
    answers: Array<{
        id: string;
        content: string;
        createdAt: string;
    }>;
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

export default function AnswerQuestionPage() {
    const params = useParams();
    const router = useRouter();
    const [question, setQuestion] = useState<Question | null>(null);
    const [answer, setAnswer] = useState('');
    const [expertId, setExpertId] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        const fetchData = async () => {
            try {
                // Fetch question
                const questionResponse = await fetch(`/api/questions/${params.id}`);
                if (!questionResponse.ok) throw new Error('Question not found');
                const questionData = await questionResponse.json();
                setQuestion(questionData);

                // Fetch or create expert
                const expertResponse = await fetch('/api/auth/experts', { method: 'POST' });
                const expertData = await expertResponse.json();
                if (expertData.expert?.id) {
                    setExpertId(expertData.expert.id);
                }
            } catch {
                setError('Failed to load question');
            } finally {
                setIsLoading(false);
            }
        };

        fetchData();
    }, [params.id]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!answer.trim()) {
            setError('Please provide an answer');
            return;
        }

        if (!expertId) {
            setError('Expert not found. Please refresh the page.');
            return;
        }

        setIsSubmitting(true);
        setError('');

        try {
            const response = await fetch('/api/answers', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    questionId: params.id,
                    expertId: expertId,
                    content: answer,
                }),
            });

            if (!response.ok) throw new Error('Failed to submit answer');

            router.push('/expert?answered=true');
        } catch {
            setError('Failed to submit answer. Please try again.');
        } finally {
            setIsSubmitting(false);
        }
    };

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

    if (!question) {
        return (
            <div className="mx-auto max-w-2xl px-4 py-16 text-center">
                <h1 className="text-2xl font-bold" style={{ color: 'var(--foreground)' }}>Question Not Found</h1>
                <p className="mt-2" style={{ color: 'var(--muted)' }}>{error || 'This question does not exist.'}</p>
                <Link href="/expert" className="mt-6 inline-block text-blue-600 hover:underline">
                    ← Back to Dashboard
                </Link>
            </div>
        );
    }

    const isAlreadyAnswered = question.answers.length > 0;

    return (
        <div className="min-h-screen py-12" style={{ backgroundColor: 'var(--background)' }}>
            <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
                {/* Back Link */}
                <Link
                    href="/expert"
                    className="mb-6 inline-flex items-center gap-2 text-sm font-medium transition-colors hover:text-blue-600"
                    style={{ color: 'var(--primary-600)' }}
                >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                    </svg>
                    Back to Dashboard
                </Link>

                {/* Question Display */}
                <div
                    className="rounded-2xl border p-6 sm:p-8"
                    style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
                >
                    {/* Header */}
                    <div className="mb-4 flex flex-wrap items-center gap-2">
                        <span
                            className="rounded-full px-3 py-1 text-sm font-medium"
                            style={{ backgroundColor: 'var(--primary-100)', color: 'var(--primary-700)' }}
                        >
                            {categoryLabels[question.category] || question.category}
                        </span>
                        <span className={`rounded-full px-3 py-1 text-sm font-medium ${question.status === 'PENDING'
                            ? 'bg-yellow-100 text-yellow-800'
                            : 'bg-green-100 text-green-800'
                            }`}>
                            {question.status === 'PENDING' ? 'Awaiting Answer' : 'Answered'}
                        </span>
                    </div>

                    <h1 className="text-2xl font-bold" style={{ color: 'var(--foreground)' }}>
                        {question.title}
                    </h1>

                    {/* Customer Info */}
                    <div className="mt-4 flex items-center gap-3 text-sm" style={{ color: 'var(--muted)' }}>
                        <span>From: <strong>{question.customer.name}</strong></span>
                        <span>•</span>
                        <span>{question.customer.email}</span>
                    </div>

                    {/* Description */}
                    <div
                        className="mt-6 whitespace-pre-wrap rounded-lg p-4 text-base leading-relaxed"
                        style={{ backgroundColor: 'var(--background)', color: 'var(--foreground)' }}
                    >
                        {question.description}
                    </div>

                    {/* Timestamp */}
                    <time
                        className="mt-4 block text-sm"
                        style={{ color: 'var(--muted)' }}
                    >
                        Asked {new Date(question.createdAt).toLocaleDateString('en-US', {
                            month: 'long',
                            day: 'numeric',
                            year: 'numeric',
                            hour: 'numeric',
                            minute: '2-digit',
                        })}
                    </time>
                </div>

                {/* Answer Form */}
                <div className="mt-8">
                    <h2 className="mb-4 text-xl font-semibold" style={{ color: 'var(--foreground)' }}>
                        {isAlreadyAnswered ? 'Your Previous Answer' : 'Your Answer'}
                    </h2>

                    {isAlreadyAnswered ? (
                        <div
                            className="rounded-xl border p-6"
                            style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
                        >
                            <div className="whitespace-pre-wrap" style={{ color: 'var(--foreground)' }}>
                                {question.answers[0].content}
                            </div>
                            <time
                                className="mt-4 block text-sm"
                                style={{ color: 'var(--muted)' }}
                            >
                                Answered {new Date(question.answers[0].createdAt).toLocaleDateString('en-US', {
                                    month: 'long',
                                    day: 'numeric',
                                    year: 'numeric',
                                })}
                            </time>
                        </div>
                    ) : (
                        <form onSubmit={handleSubmit}>
                            {error && (
                                <div className="mb-4 rounded-lg bg-red-50 p-4 text-red-700">
                                    {error}
                                </div>
                            )}

                            <Textarea
                                value={answer}
                                onChange={(e) => setAnswer(e.target.value)}
                                placeholder="Provide a detailed, helpful answer to this customer's question. Include:
• Possible causes of the issue
• Step-by-step diagnostic or repair instructions
• Safety warnings where applicable
• Recommendations for when to seek professional help"
                                rows={10}
                                required
                            />

                            <div className="mt-6 flex items-center justify-between">
                                <p className="text-sm" style={{ color: 'var(--muted)' }}>
                                    Your answer will be sent to the customer.
                                </p>
                                <Button
                                    type="submit"
                                    variant="primary"
                                    size="lg"
                                    isLoading={isSubmitting}
                                >
                                    Submit Answer
                                </Button>
                            </div>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
}
