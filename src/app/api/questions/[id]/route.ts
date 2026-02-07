import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;

        const question = await prisma.question.findUnique({
            where: { id },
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
                    orderBy: { createdAt: 'asc' },
                },
                messages: {
                    include: {
                        user: {
                            select: { name: true, role: true },
                        },
                    },
                    orderBy: { createdAt: 'asc' },
                },
            },
        });

        if (!question) {
            return NextResponse.json(
                { error: 'Question not found' },
                { status: 404 }
            );
        }

        return NextResponse.json(question);
    } catch (error) {
        console.error('Error fetching question:', error);
        return NextResponse.json(
            { error: 'Failed to fetch question' },
            { status: 500 }
        );
    }
}

export async function PATCH(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const body = await request.json();
        const { status } = body;

        const question = await prisma.question.update({
            where: { id },
            data: { status },
        });

        return NextResponse.json(question);
    } catch (error) {
        console.error('Error updating question:', error);
        return NextResponse.json(
            { error: 'Failed to update question' },
            { status: 500 }
        );
    }
}
