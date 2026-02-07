import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { hashPassword } from '@/lib/auth';

// This endpoint creates an expert user for testing
// In production, this would be removed or secured
export async function POST() {
    try {
        // Check if expert already exists
        const existingExpert = await prisma.user.findUnique({
            where: { email: 'expert@techanswer.com' },
        });

        if (existingExpert) {
            return NextResponse.json({
                message: 'Expert already exists',
                expert: {
                    id: existingExpert.id,
                    email: existingExpert.email,
                    name: existingExpert.name,
                },
            });
        }

        // Create expert user
        const expertPassword = await hashPassword('expert123');
        const expert = await prisma.user.create({
            data: {
                email: 'expert@techanswer.com',
                name: 'John D.',
                passwordHash: expertPassword,
                role: 'EXPERT',
                expertise: 'ASE Master Certified Diesel Technician • 15+ years experience with Freightliner, Peterbilt, Kenworth, International',
            },
        });

        return NextResponse.json({
            message: 'Expert created successfully',
            expert: {
                id: expert.id,
                email: expert.email,
                name: expert.name,
            },
        });
    } catch (error) {
        console.error('Error creating expert:', error);
        return NextResponse.json(
            { error: 'Failed to create expert' },
            { status: 500 }
        );
    }
}

export async function GET() {
    try {
        const experts = await prisma.user.findMany({
            where: { role: 'EXPERT' },
            select: {
                id: true,
                email: true,
                name: true,
                expertise: true,
            },
        });

        return NextResponse.json(experts);
    } catch (error) {
        console.error('Error fetching experts:', error);
        return NextResponse.json(
            { error: 'Failed to fetch experts' },
            { status: 500 }
        );
    }
}
