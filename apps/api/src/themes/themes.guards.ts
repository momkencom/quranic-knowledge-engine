import { randomUUID } from 'node:crypto';
import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthService, type AuthenticatedReviewer } from '../auth/auth.service.js';

interface ThemesRequest {
  headers: { authorization?: string; 'x-request-id'?: string | string[] };
  requestId?: string;
  reviewer?: AuthenticatedReviewer;
}

@Injectable()
export class ThemesEditorGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ThemesRequest>();
    const match = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '');
    if (!match) throw new UnauthorizedException('Quranic Themes editor authentication is required.');
    const reviewer = await this.auth.authenticate(match[1]!);
    if (!reviewer) throw new UnauthorizedException('Editor session is invalid or expired.');
    if (!reviewer.permissions.includes('qke.themes.manage') && !reviewer.permissions.includes('qke.themes.review')) throw new ForbiddenException('Missing qke.themes.manage or qke.themes.review permission.');
    request.reviewer = reviewer;
    const supplied = request.headers['x-request-id'];
    const candidate = Array.isArray(supplied) ? supplied[0] : supplied;
    request.requestId = candidate && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidate)
      ? candidate : randomUUID();
    context.switchToHttp().getResponse<{ setHeader(name: string, value: string): void }>().setHeader('X-Request-Id', request.requestId);
    return true;
  }
}

@Injectable()
export class ThemesReviewerGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ThemesRequest>();
    const match = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '');
    if (!match) throw new UnauthorizedException('Quranic Themes reviewer authentication is required.');
    const reviewer = await this.auth.authenticate(match[1]!);
    if (!reviewer) throw new UnauthorizedException('Reviewer session is invalid or expired.');
    if (!reviewer.permissions.includes('qke.themes.review')) throw new ForbiddenException('Missing qke.themes.review permission.');
    request.reviewer = reviewer;
    const supplied = request.headers['x-request-id'];
    const candidate = Array.isArray(supplied) ? supplied[0] : supplied;
    request.requestId = candidate && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidate)
      ? candidate : randomUUID();
    context.switchToHttp().getResponse<{ setHeader(name: string, value: string): void }>().setHeader('X-Request-Id', request.requestId);
    return true;
  }
}


@Injectable()
export class ThemesAdminGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ThemesRequest>();
    const match = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '');
    if (!match) throw new UnauthorizedException('Quranic Themes administrator authentication is required.');
    const reviewer = await this.auth.authenticate(match[1]!);
    if (!reviewer) throw new UnauthorizedException('Administrator session is invalid or expired.');
    if (!reviewer.permissions.includes('qke.themes.admin')) throw new ForbiddenException('Missing qke.themes.admin permission.');
    request.reviewer = reviewer;
    const supplied = request.headers['x-request-id'];
    const candidate = Array.isArray(supplied) ? supplied[0] : supplied;
    request.requestId = candidate && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidate)
      ? candidate : randomUUID();
    context.switchToHttp().getResponse<{ setHeader(name: string, value: string): void }>().setHeader('X-Request-Id', request.requestId);
    return true;
  }
}
