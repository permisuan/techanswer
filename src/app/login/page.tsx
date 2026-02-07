'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Button from '@/components/Button';
import Input from '@/components/Input';

export default function LoginPage() {
    const router = useRouter();
    const [isLoading, setIsLoading] = useState(false);
    const [isExpert, setIsExpert] = useState(false);
    const [formData, setFormData] = useState({
        email: '',
        password: '',
    });
    const [error, setError] = useState('');

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
        setError('');
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setError('');

        // For MVP: Simple login simulation
        // In production, this would validate against the database
        try {
            // Simulate API call
            await new Promise(resolve => setTimeout(resolve, 500));

            // For testing, just redirect based on mode
            if (isExpert) {
                router.push('/expert');
            } else {
                router.push('/my-questions?email=' + encodeURIComponent(formData.email));
            }
        } catch {
            setError('Login failed. Please try again.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center py-12 px-4" style={{ backgroundColor: 'var(--background)' }}>
            <div className="w-full max-w-md">
                {/* Header */}
                <div className="text-center mb-8">
                    <h1 className="text-3xl font-bold" style={{ color: 'var(--foreground)' }}>
                        {isExpert ? 'Expert Sign In' : 'Sign In'}
                    </h1>
                    <p className="mt-2" style={{ color: 'var(--muted)' }}>
                        {isExpert
                            ? 'Access your expert dashboard'
                            : 'View your questions and answers'}
                    </p>
                </div>

                {/* Toggle */}
                <div className="mb-6 flex rounded-lg p-1" style={{ backgroundColor: 'var(--border)' }}>
                    <button
                        type="button"
                        onClick={() => setIsExpert(false)}
                        className={`flex-1 rounded-md py-2 text-sm font-medium transition-colors ${!isExpert
                                ? 'bg-white dark:bg-slate-800 shadow-sm'
                                : 'hover:text-blue-600'
                            }`}
                        style={{ color: !isExpert ? 'var(--foreground)' : 'var(--muted)' }}
                    >
                        Customer
                    </button>
                    <button
                        type="button"
                        onClick={() => setIsExpert(true)}
                        className={`flex-1 rounded-md py-2 text-sm font-medium transition-colors ${isExpert
                                ? 'bg-white dark:bg-slate-800 shadow-sm'
                                : 'hover:text-blue-600'
                            }`}
                        style={{ color: isExpert ? 'var(--foreground)' : 'var(--muted)' }}
                    >
                        Expert
                    </button>
                </div>

                {/* Form */}
                <form
                    onSubmit={handleSubmit}
                    className="rounded-2xl border p-6 sm:p-8"
                    style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
                >
                    {error && (
                        <div className="mb-6 rounded-lg bg-red-50 p-4 text-red-700 text-sm">
                            {error}
                        </div>
                    )}

                    <div className="space-y-4">
                        <Input
                            label="Email Address"
                            name="email"
                            type="email"
                            placeholder="you@example.com"
                            value={formData.email}
                            onChange={handleChange}
                            required
                        />
                        <Input
                            label="Password"
                            name="password"
                            type="password"
                            placeholder="••••••••"
                            value={formData.password}
                            onChange={handleChange}
                            required
                        />
                    </div>

                    <Button
                        type="submit"
                        variant="primary"
                        size="lg"
                        isLoading={isLoading}
                        className="w-full mt-6"
                    >
                        Sign In
                    </Button>

                    {/* Testing Notice */}
                    <div
                        className="mt-6 rounded-lg p-4 text-center"
                        style={{ backgroundColor: 'var(--primary-50)' }}
                    >
                        <p className="text-sm" style={{ color: 'var(--primary-700)' }}>
                            <strong>Testing Mode:</strong> Any email/password will work.
                            {isExpert && ' Expert dashboard will be shown.'}
                        </p>
                    </div>
                </form>

                {/* Links */}
                <p className="mt-6 text-center text-sm" style={{ color: 'var(--muted)' }}>
                    Don&apos;t have an account?{' '}
                    <Link href="/ask" className="font-medium text-blue-600 hover:underline">
                        Ask a Question
                    </Link>
                </p>
            </div>
        </div>
    );
}
