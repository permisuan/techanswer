import Link from 'next/link';

interface QuestionCardProps {
    id: string;
    title: string;
    description: string;
    category: string;
    status: 'PENDING' | 'ANSWERED' | 'CLOSED';
    createdAt: Date;
    customerName?: string;
    isExpertView?: boolean;
}

const statusColors = {
    PENDING: { bg: 'bg-yellow-100', text: 'text-yellow-800', label: 'Waiting for Expert' },
    ANSWERED: { bg: 'bg-green-100', text: 'text-green-800', label: 'Answered' },
    CLOSED: { bg: 'bg-gray-100', text: 'text-gray-800', label: 'Closed' },
};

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

export default function QuestionCard({
    id,
    title,
    description,
    category,
    status,
    createdAt,
    customerName,
    isExpertView = false,
}: QuestionCardProps) {
    const statusStyle = statusColors[status];
    const href = isExpertView ? `/expert/answer/${id}` : `/questions/${id}`;

    return (
        <Link href={href}>
            <article
                className="group rounded-xl border p-5 transition-all hover:shadow-lg"
                style={{
                    backgroundColor: 'var(--card)',
                    borderColor: 'var(--border)',
                }}
            >
                <div className="mb-3 flex items-start justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-2">
                        <span
                            className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium"
                            style={{ backgroundColor: 'var(--primary-100)', color: 'var(--primary-700)' }}
                        >
                            {categoryLabels[category] || category}
                        </span>
                        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${statusStyle.bg} ${statusStyle.text}`}>
                            {statusStyle.label}
                        </span>
                    </div>
                    <time
                        className="text-xs whitespace-nowrap"
                        style={{ color: 'var(--muted)' }}
                        dateTime={createdAt.toISOString()}
                    >
                        {new Date(createdAt).toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            hour: 'numeric',
                            minute: '2-digit',
                        })}
                    </time>
                </div>

                <h3
                    className="mb-2 text-lg font-semibold leading-snug group-hover:text-blue-600 transition-colors"
                    style={{ color: 'var(--foreground)' }}
                >
                    {title}
                </h3>

                <p
                    className="line-clamp-2 text-sm"
                    style={{ color: 'var(--muted)' }}
                >
                    {description}
                </p>

                {customerName && isExpertView && (
                    <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>
                        Asked by <span className="font-medium">{customerName}</span>
                    </p>
                )}

                <div
                    className="mt-4 flex items-center text-sm font-medium transition-colors group-hover:text-blue-600"
                    style={{ color: 'var(--primary-600)' }}
                >
                    {isExpertView ? 'Answer Question' : 'View Details'}
                    <svg className="ml-1 h-4 w-4 transition-transform group-hover:translate-x-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                </div>
            </article>
        </Link>
    );
}
