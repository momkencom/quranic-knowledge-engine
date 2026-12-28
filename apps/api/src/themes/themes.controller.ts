import {
  Body, Controller, Get, Inject, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards
} from '@nestjs/common';
import type { AuthenticatedReviewer } from '../auth/auth.service.js';
import { ThemesAdminGuard, ThemesEditorGuard, ThemesReviewerGuard } from './themes.guards.js';
import { ThemesService } from './themes.service.js';

interface ThemesAuthenticatedRequest { reviewer: AuthenticatedReviewer }

@Controller('v1')
export class ThemesController {
  constructor(private readonly themes: ThemesService) {}

  @Get('themes/tree')
  tree() { return this.themes.tree(); }

  @Get('themes/:id')
  get(@Param('id', new ParseUUIDPipe()) id: string) { return this.themes.get(id); }

  @Get('verses/:surah/:ayah/themes')
  verseThemes(
    @Param('surah', ParseIntPipe) surah: number,
    @Param('ayah', ParseIntPipe) ayah: number,
    @Query('locale') locale?: string
  ) {
    return this.themes.listVerseThemes(surah, ayah, locale ?? 'ar');
  }

  @Get('themes/:id/verses')
  verses(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string
  ) {
    return this.themes.listThemeVerses(id, Number(limit ?? 50), Number(offset ?? 0));
  }

  @Get('admin/themes/:id/events')
  @UseGuards(ThemesEditorGuard)
  themeEvents(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('limit') limit?: string
  ) {
    return this.themes.listThemeEvents(id, Number(limit ?? 100));
  }

  @Get('admin/themes')
  @UseGuards(ThemesEditorGuard)
  adminList(@Query('status') status?: string) {
    return this.themes.adminList(status);
  }

  @Post('admin/themes')
  @UseGuards(ThemesEditorGuard)
  create(@Body() body: unknown, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.create(body, request.reviewer);
  }

  @Patch('admin/themes/:id')
  @UseGuards(ThemesEditorGuard)
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() request: ThemesAuthenticatedRequest
  ) {
    return this.themes.updateDraft(id, body, request.reviewer);
  }

  @Post('admin/themes/:id/labels')
  @UseGuards(ThemesEditorGuard)
  addLabel(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    return this.themes.addLabel(id, body);
  }

  @Post('admin/themes/:id/relations')
  @UseGuards(ThemesEditorGuard)
  addRelation(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() request: ThemesAuthenticatedRequest
  ) {
    return this.themes.addRelation(id, body, request.reviewer);
  }

  @Post('admin/themes/:id/retire')
  @UseGuards(ThemesAdminGuard)
  retireTheme(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.retireTheme(id, request.reviewer);
  }

  @Post('admin/themes/:id/submit')
  @UseGuards(ThemesEditorGuard)
  submitTheme(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.submit(id, request.reviewer);
  }

  @Post('admin/themes/:id/approve')
  @UseGuards(ThemesReviewerGuard)
  approveTheme(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.approveTheme(id, request.reviewer);
  }

  @Get('admin/theme-assignments')
  @UseGuards(ThemesEditorGuard)
  adminListAssignments(@Query('status') status?: string) {
    return this.themes.adminListAssignments(status);
  }

  @Get('admin/themes/source-references')
  @UseGuards(ThemesEditorGuard)
  listSourceReferences(@Query('search') search?: string) {
    return this.themes.listSourceReferences(search ?? '');
  }

  @Post('admin/theme-assignments')
  @UseGuards(ThemesEditorGuard)
  createAssignment(@Body() body: unknown, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.createAssignment(body, request.reviewer);
  }

  @Post('admin/theme-assignments/:id/submit')
  @UseGuards(ThemesEditorGuard)
  submitAssignment(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.submitAssignment(id, request.reviewer);
  }

  @Post('admin/theme-assignments/:id/reject')
  @UseGuards(ThemesReviewerGuard)
  rejectAssignment(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() request: ThemesAuthenticatedRequest
  ) {
    return this.themes.rejectAssignment(id, request.reviewer, body);
  }

  @Post('admin/theme-assignments/:id/approve')
  @UseGuards(ThemesReviewerGuard)
  approveAssignment(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.approveAssignment(id, request.reviewer);
  }
}
