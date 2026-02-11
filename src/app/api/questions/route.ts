import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { hashPassword } from '@/lib/auth';
import { Category } from '@/generated/prisma/enums';

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const { customerName, customerEmail, title, category, truckInfo, description } = body;

        // Validate required fields
        if (!customerName || !customerEmail || !title || !category || !description) {
            return NextResponse.json(
                { error: 'Missing required fields' },
                { status: 400 }
            );
        }

        // Check if user already exists, or create a new one
        let user = await prisma.user.findUnique({
            where: { email: customerEmail },
        });

        if (!user) {
            // Create a new customer user with a temporary password
            const tempPassword = await hashPassword(Math.random().toString(36));
            user = await prisma.user.create({
                data: {
                    email: customerEmail,
                    name: customerName,
                    passwordHash: tempPassword,
                    role: 'CUSTOMER',
                },
            });
        }

        // Combine truck info with description if provided
        const fullDescription = truckInfo
            ? `**Truck Info:** ${truckInfo}\n\n${description}`
            : description;

        // Create the question
        const question = await prisma.question.create({
            data: {
                title,
                description: fullDescription,
                category: category as Category,
                customerId: user.id,
            },
        });

        return NextResponse.json({
            id: question.id,
            message: 'Question submitted successfully',
        });
    } catch (error) {
        console.error('Error creating question:', error);
        console.error('Error details:', JSON.stringify(error, Object.getOwnPropertyNames(error), 2));
        return NextResponse.json(
            { error: 'Failed to create question', details: String(error) },
            { status: 500 }
        );
    }
}

export async function GET(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const status = searchParams.get('status');
        const customerId = searchParams.get('customerId');

        const where: Record<string, unknown> = {};

        if (status) {
            where.status = status;
        }

        if (customerId) {
            where.customerId = customerId;
        }

        const questions = await prisma.question.findMany({
            where,
            include: {
                customer: {
                    select: { name: true, email: true },
                },
                answers: {
                    include: {
                        expert: {
                            select: { name: true, expertise: true },
                        },
                    },
                },
            },
            orderBy: { createdAt: 'desc' },
        });

        return NextResponse.json(questions);
    } catch (error) {
        console.error('Error fetching questions:', error);
        return NextResponse.json(
            { error: 'Failed to fetch questions' },
            { status: 500 }
        );
    }
}
