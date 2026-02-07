'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Button from '@/components/Button';
import Input from '@/components/Input';
import Textarea from '@/components/Textarea';
import Select from '@/components/Select';

const categories = [
    { value: '', label: 'Select a category...' },
    { value: 'ENGINE', label: 'Engine' },
    { value: 'TRANSMISSION', label: 'Transmission' },
    { value: 'ELECTRICAL', label: 'Electrical' },
    { value: 'BRAKES', label: 'Brakes' },
    { value: 'SUSPENSION', label: 'Suspension' },
    { value: 'HVAC', label: 'HVAC / Climate Control' },
    { value: 'FUEL_SYSTEM', label: 'Fuel System' },
    { value: 'EXHAUST', label: 'Exhaust / Emissions' },
    { value: 'DIAGNOSTICS', label: 'Diagnostics / Codes' },
    { value: 'OTHER', label: 'Other' },
];

export default function AskPage() {
    const router = useRouter();
    const [isLoading, setIsLoading] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});

    const [formData, setFormData] = useState({
        customerName: '',
        customerEmail: '',
        title: '',
        category: '',
        truckInfo: '',
        description: '',
    });

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
        // Clear error when user starts typing
        if (errors[name]) {
            setErrors(prev => ({ ...prev, [name]: '' }));
        }
    };

    const validate = () => {
        const newErrors: Record<string, string> = {};

        if (!formData.customerName.trim()) newErrors.customerName = 'Name is required';
        if (!formData.customerEmail.trim()) {
            newErrors.customerEmail = 'Email is required';
        } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.customerEmail)) {
            newErrors.customerEmail = 'Please enter a valid email';
        }
        if (!formData.title.trim()) newErrors.title = 'Please provide a brief summary';
        if (!formData.category) newErrors.category = 'Please select a category';
        if (!formData.description.trim()) {
            newErrors.description = 'Please describe your issue';
        } else if (formData.description.trim().length < 50) {
            newErrors.description = 'Please provide more detail (at least 50 characters)';
        }

        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!validate()) return;

        setIsLoading(true);

        try {
            const response = await fetch('/api/questions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(formData),
            });

            if (!response.ok) {
                throw new Error('Failed to submit question');
            }

            const data = await response.json();
            router.push(`/questions/${data.id}?success=true`);
        } catch {
            setErrors({ submit: 'Failed to submit question. Please try again.' });
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="min-h-screen py-12" style={{ backgroundColor: 'var(--background)' }}>
            <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8">
                {/* Header */}
                <div className="mb-8 text-center">
                    <h1 className="text-3xl font-bold tracking-tight sm:text-4xl" style={{ color: 'var(--foreground)' }}>
                        Ask a Truck Expert
                    </h1>
                    <p className="mt-3 text-lg" style={{ color: 'var(--muted)' }}>
                        Describe your issue in detail and our certified mechanics will help you diagnose and fix it.
                    </p>
                </div>

                {/* Form */}
                <form
                    onSubmit={handleSubmit}
                    className="rounded-2xl border p-6 sm:p-8"
                    style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
                >
                    {errors.submit && (
                        <div className="mb-6 rounded-lg bg-red-50 p-4 text-red-700">
                            {errors.submit}
                        </div>
                    )}

                    {/* Personal Info */}
                    <div className="mb-8">
                        <h2 className="mb-4 text-lg font-semibold" style={{ color: 'var(--foreground)' }}>
                            Your Information
                        </h2>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Input
                                label="Your Name"
                                name="customerName"
                                placeholder="John Doe"
                                value={formData.customerName}
                                onChange={handleChange}
                                error={errors.customerName}
                                required
                            />
                            <Input
                                label="Email Address"
                                name="customerEmail"
                                type="email"
                                placeholder="john@example.com"
                                value={formData.customerEmail}
                                onChange={handleChange}
                                error={errors.customerEmail}
                                required
                            />
                        </div>
                    </div>

                    {/* Question Details */}
                    <div className="mb-8">
                        <h2 className="mb-4 text-lg font-semibold" style={{ color: 'var(--foreground)' }}>
                            Question Details
                        </h2>
                        <div className="space-y-4">
                            <Input
                                label="Brief Summary"
                                name="title"
                                placeholder="e.g., 2018 Freightliner Cascadia won't start"
                                value={formData.title}
                                onChange={handleChange}
                                error={errors.title}
                                required
                            />

                            <Select
                                label="Category"
                                name="category"
                                value={formData.category}
                                onChange={handleChange}
                                options={categories}
                                error={errors.category}
                                required
                            />

                            <Input
                                label="Truck Information (optional)"
                                name="truckInfo"
                                placeholder="e.g., 2018 Freightliner Cascadia, DD15 engine, 450k miles"
                                value={formData.truckInfo}
                                onChange={handleChange}
                                helperText="Include year, make, model, engine, and mileage if possible"
                            />

                            <Textarea
                                label="Describe Your Issue"
                                name="description"
                                placeholder="Please describe the problem in detail. Include:&#10;• What symptoms you're experiencing&#10;• When the problem started&#10;• Any error codes shown&#10;• What you've already tried"
                                value={formData.description}
                                onChange={handleChange}
                                error={errors.description}
                                required
                                rows={6}
                            />
                        </div>
                    </div>

                    {/* Pricing Notice - Stubbed for now */}
                    <div
                        className="mb-8 rounded-lg p-4"
                        style={{ backgroundColor: 'var(--primary-50)' }}
                    >
                        <div className="flex items-start gap-3">
                            <svg className="h-5 w-5 flex-shrink-0 mt-0.5" style={{ color: 'var(--primary-600)' }} fill="currentColor" viewBox="0 0 20 20">
                                <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                            </svg>
                            <div>
                                <p className="text-sm font-medium" style={{ color: 'var(--primary-700)' }}>
                                    Testing Mode
                                </p>
                                <p className="mt-0.5 text-sm" style={{ color: 'var(--primary-600)' }}>
                                    Questions are free during testing. Billing will be added later.
                                </p>
                            </div>
                        </div>
                    </div>

                    <Button
                        type="submit"
                        variant="primary"
                        size="lg"
                        isLoading={isLoading}
                        className="w-full"
                    >
                        Submit Your Question
                    </Button>
                </form>
            </div>
        </div>
    );
}
