import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export async function GET(request: NextRequest) {
    try {
        const sessionId = request.cookies.get('ta_session')?.value;

        if (!sessionId) {
            return NextResponse.json(
                { error: 'Not authenticated' },
                { status: 401 }
            );
        }

        const user = await prisma.user.findUnique({
            where: { id: sessionId },
            select: {
                id: true,
                email: true,
                name: true,
                role: true,
                expertise: true,
            },
        });

        if (!user) {
            // Invalid session, clear cookie
            const response = NextResponse.json(
                { error: 'Session expired' },
                { status: 401 }
            );
            response.cookies.delete('ta_session');
            return response;
        }

        return NextResponse.json(user);
    } catch (error) {
        console.error('Auth check error:', error);
        return NextResponse.json(
            { error: 'Auth check failed' },
            { status: 500 }
        );
    }
}
