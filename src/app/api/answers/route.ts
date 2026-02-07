import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const { questionId, expertId, content } = body;

        // Validate required fields
        if (!questionId || !expertId || !content) {
            return NextResponse.json(
                { error: 'Missing required fields' },
                { status: 400 }
            );
        }

        // Create the answer
        const answer = await prisma.answer.create({
            data: {
                content,
                questionId,
                expertId,
            },
        });

        // Update question status to ANSWERED
        await prisma.question.update({
            where: { id: questionId },
            data: { status: 'ANSWERED' },
        });

        return NextResponse.json({
            id: answer.id,
            message: 'Answer submitted successfully',
        });
    } catch (error) {
        console.error('Error creating answer:', error);
        return NextResponse.json(
            { error: 'Failed to create answer' },
            { status: 500 }
        );
    }
}
