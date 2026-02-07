import Link from "next/link";

export default function Home() {
  return (
    <div className="flex flex-col">
      {/* Hero Section */}
      <section
        className="relative overflow-hidden py-20 sm:py-32"
        style={{
          background: 'linear-gradient(135deg, var(--primary-900) 0%, var(--primary-700) 50%, var(--primary-600) 100%)'
        }}
      >
        {/* Background Pattern */}
        <div className="absolute inset-0 opacity-10">
          <svg className="h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
            <pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse">
              <path d="M 10 0 L 0 0 0 10" fill="none" stroke="white" strokeWidth="0.5" />
            </pattern>
            <rect width="100" height="100" fill="url(#grid)" />
          </svg>
        </div>

        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
              Expert Answers for Your <span className="text-orange-400">MD/HD Truck</span> Questions
            </h1>
            <p className="mt-6 text-lg leading-8 text-blue-100 sm:text-xl">
              Get fast, reliable answers from certified diesel mechanics. Save time and money with expert guidance for your commercial vehicle repairs.
            </p>
            <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row">
              <Link
                href="/ask"
                className="inline-flex items-center justify-center rounded-xl bg-orange-500 px-8 py-4 text-lg font-semibold text-white shadow-lg transition-all hover:bg-orange-600 hover:shadow-xl hover:-translate-y-0.5"
              >
                Ask an Expert Now
                <svg className="ml-2 h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>
              </Link>
              <Link
                href="#how-it-works"
                className="inline-flex items-center justify-center rounded-xl border-2 border-white/30 px-8 py-4 text-lg font-semibold text-white transition-all hover:bg-white/10"
              >
                See How It Works
              </Link>
            </div>
          </div>
        </div>

        {/* Truck Silhouette */}
        <div className="absolute bottom-0 left-0 right-0 h-24 opacity-20">
          <svg viewBox="0 0 1200 100" className="h-full w-full" preserveAspectRatio="none">
            <path
              d="M0,100 L0,80 L100,80 L100,40 L200,40 L200,30 L350,30 L370,50 L500,50 L520,30 L600,30 L600,80 L800,80 L800,50 L850,50 L850,30 L950,30 L970,50 L1050,50 L1050,80 L1200,80 L1200,100 Z"
              fill="white"
            />
          </svg>
        </div>
      </section>

      {/* Trust Bar */}
      <section className="border-b py-6" style={{ borderColor: 'var(--border)' }}>
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-center gap-8 text-center">
            <div className="flex items-center gap-2">
              <svg className="h-6 w-6 text-green-500" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
              </svg>
              <span className="font-medium" style={{ color: 'var(--foreground)' }}>Certified Mechanics</span>
            </div>
            <div className="flex items-center gap-2">
              <svg className="h-6 w-6 text-green-500" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
              </svg>
              <span className="font-medium" style={{ color: 'var(--foreground)' }}>Fast Response Time</span>
            </div>
            <div className="flex items-center gap-2">
              <svg className="h-6 w-6 text-green-500" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
              </svg>
              <span className="font-medium" style={{ color: 'var(--foreground)' }}>Satisfaction Guaranteed</span>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl" style={{ color: 'var(--foreground)' }}>
              How It Works
            </h2>
            <p className="mt-4 text-lg" style={{ color: 'var(--muted)' }}>
              Get expert help in three simple steps
            </p>
          </div>

          <div className="mt-16 grid gap-8 sm:grid-cols-3">
            {/* Step 1 */}
            <div className="relative flex flex-col items-center text-center">
              <div
                className="flex h-16 w-16 items-center justify-center rounded-full text-2xl font-bold text-white"
                style={{ backgroundColor: 'var(--primary-600)' }}
              >
                1
              </div>
              <h3 className="mt-6 text-xl font-semibold" style={{ color: 'var(--foreground)' }}>
                Describe Your Issue
              </h3>
              <p className="mt-2" style={{ color: 'var(--muted)' }}>
                Tell us about your truck problem - include details like make, model, year, and symptoms.
              </p>
            </div>

            {/* Step 2 */}
            <div className="relative flex flex-col items-center text-center">
              <div
                className="flex h-16 w-16 items-center justify-center rounded-full text-2xl font-bold text-white"
                style={{ backgroundColor: 'var(--primary-600)' }}
              >
                2
              </div>
              <h3 className="mt-6 text-xl font-semibold" style={{ color: 'var(--foreground)' }}>
                Expert Reviews
              </h3>
              <p className="mt-2" style={{ color: 'var(--muted)' }}>
                Our certified diesel mechanics analyze your question and prepare a detailed response.
              </p>
            </div>

            {/* Step 3 */}
            <div className="relative flex flex-col items-center text-center">
              <div
                className="flex h-16 w-16 items-center justify-center rounded-full text-2xl font-bold text-white"
                style={{ backgroundColor: 'var(--primary-600)' }}
              >
                3
              </div>
              <h3 className="mt-6 text-xl font-semibold" style={{ color: 'var(--foreground)' }}>
                Get Your Answer
              </h3>
              <p className="mt-2" style={{ color: 'var(--muted)' }}>
                Receive expert guidance with step-by-step instructions to solve your problem.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Categories */}
      <section className="py-20" style={{ backgroundColor: 'var(--card)' }}>
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl" style={{ color: 'var(--foreground)' }}>
              We Cover All Truck Systems
            </h2>
            <p className="mt-4 text-lg" style={{ color: 'var(--muted)' }}>
              From engine to exhaust, our experts have you covered
            </p>
          </div>

          <div className="mt-12 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {[
              { name: 'Engine', icon: '⚙️' },
              { name: 'Transmission', icon: '🔧' },
              { name: 'Electrical', icon: '⚡' },
              { name: 'Brakes', icon: '🛑' },
              { name: 'Suspension', icon: '🔩' },
              { name: 'HVAC', icon: '❄️' },
              { name: 'Fuel System', icon: '⛽' },
              { name: 'Exhaust', icon: '💨' },
              { name: 'Diagnostics', icon: '📊' },
              { name: 'Other', icon: '🔍' },
            ].map((category) => (
              <div
                key={category.name}
                className="flex flex-col items-center rounded-xl border p-4 transition-all hover:shadow-md hover:-translate-y-1"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--background)' }}
              >
                <span className="text-3xl">{category.icon}</span>
                <span className="mt-2 text-sm font-medium" style={{ color: 'var(--foreground)' }}>
                  {category.name}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Expert Section */}
      <section className="py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <div>
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl" style={{ color: 'var(--foreground)' }}>
                Real Experts. Real Answers.
              </h2>
              <p className="mt-4 text-lg" style={{ color: 'var(--muted)' }}>
                Our mechanics have decades of combined experience working on medium and heavy-duty commercial vehicles. From Freightliners to Peterbilts, Internationals to Kenworths - we&apos;ve seen it all.
              </p>
              <ul className="mt-8 space-y-4">
                {[
                  'ASE Certified Diesel Technicians',
                  'Factory-trained on major brands',
                  'Fleet maintenance experience',
                  'Decades of real-world experience',
                ].map((item) => (
                  <li key={item} className="flex items-center gap-3">
                    <svg className="h-5 w-5 flex-shrink-0 text-green-500" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                    </svg>
                    <span style={{ color: 'var(--foreground)' }}>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div
              className="rounded-2xl border p-8"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--card)' }}
            >
              <div className="flex items-center gap-4">
                <div
                  className="flex h-16 w-16 items-center justify-center rounded-full text-2xl font-bold text-white"
                  style={{ backgroundColor: 'var(--primary-600)' }}
                >
                  JD
                </div>
                <div>
                  <h3 className="text-lg font-semibold" style={{ color: 'var(--foreground)' }}>
                    Expert Diesel Tech
                  </h3>
                  <p className="text-sm" style={{ color: 'var(--muted)' }}>
                    ASE Master Certified • 15+ Years Experience
                  </p>
                </div>
              </div>
              <blockquote className="mt-6 italic" style={{ color: 'var(--muted)' }}>
                &ldquo;I&apos;ve worked on everything from Class 5 box trucks to Class 8 over-the-road tractors. Let me help you diagnose and fix your truck issues.&rdquo;
              </blockquote>
            </div>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section
        className="py-20"
        style={{
          background: 'linear-gradient(135deg, var(--accent-600) 0%, var(--accent-500) 100%)'
        }}
      >
        <div className="mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
          <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Ready to Get Expert Help?
          </h2>
          <p className="mt-4 text-lg text-orange-100">
            Stop guessing and start fixing. Ask our experts today.
          </p>
          <Link
            href="/ask"
            className="mt-8 inline-flex items-center justify-center rounded-xl bg-white px-8 py-4 text-lg font-semibold shadow-lg transition-all hover:shadow-xl hover:-translate-y-0.5"
            style={{ color: 'var(--accent-700)' }}
          >
            Ask Your Question
            <svg className="ml-2 h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
            </svg>
          </Link>
        </div>
      </section>
    </div>
  );
}
