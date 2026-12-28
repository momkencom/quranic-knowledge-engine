import {
  Body, Controller, Delete, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards
} from '@nestjs/common';
import type { AuthenticatedReviewer } from '../auth/auth.service.js';
import { ThemesAdminGuard, ThemesEditorGuard, ThemesReviewerGuard } from './themes.guards.js';
import { ThemesService } from './themes.service.js';

interface ThemesAuthenticatedRequest { reviewer: AuthenticatedReviewer; requestId?: string }
const actor = (request: ThemesAuthenticatedRequest) => ({ ...request.reviewer, requestId: request.requestId });

@Controller('v1')
export class ThemesController {
  constructor(private readonly themes: ThemesService) {}

  @Get('themes/tree')
  tree() { return this.themes.tree(); }

  @Get('themes/:id/relations')
  publishedRelations(@Param('id', new ParseUUIDPipe()) id: string) { return this.themes.listPublishedThemeRelations(id); }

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

  @Get('admin/themes/:id')
  @UseGuards(ThemesEditorGuard)
  adminGetTheme(@Param('id', new ParseUUIDPipe()) id: string) { return this.themes.adminGetTheme(id); }

  @Get('admin/themes')
  @UseGuards(ThemesEditorGuard)
  adminList(@Query('status') status?: string) {
    return this.themes.adminList(status);
  }

  @Post('admin/themes')
  @UseGuards(ThemesEditorGuard)
  create(@Body() body: unknown, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.create(body, actor(request));
  }

  @Delete('admin/themes/:id')
  @UseGuards(ThemesAdminGuard)
  deleteTheme(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.retireTheme(id,actor(request));
  }

  @Patch('admin/themes/:id')
  @UseGuards(ThemesEditorGuard)
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() request: ThemesAuthenticatedRequest
  ) {
    return this.themes.updateDraft(id, body, actor(request));
  }

  @Post('admin/themes/:id/labels')
  @UseGuards(ThemesEditorGuard)
  addLabel(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.addLabel(id, body, actor(request));
  }


  @Patch('admin/themes/:id/labels/:labelId')
  @UseGuards(ThemesEditorGuard)
  updateLabel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('labelId', new ParseUUIDPipe()) labelId: string,
    @Body() body: unknown,
    @Req() request: ThemesAuthenticatedRequest
  ) { return this.themes.updateLabel(id,labelId,body,actor(request)); }

  @Delete('admin/themes/:id/labels/:labelId')
  @UseGuards(ThemesEditorGuard)
  deleteLabel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('labelId', new ParseUUIDPipe()) labelId: string,
    @Req() request: ThemesAuthenticatedRequest
  ) { return this.themes.deleteLabel(id,labelId,actor(request)); }

  @Get('admin/themes/:id/relations')
  @UseGuards(ThemesEditorGuard)
  listRelations(@Param('id', new ParseUUIDPipe()) id: string) { return this.themes.listThemeRelations(id); }


  @Get('admin/theme-relations/:id')
  @UseGuards(ThemesEditorGuard)
  getRelation(@Param('id', new ParseUUIDPipe()) id: string) { return this.themes.getThemeRelation(id); }

  @Patch('admin/theme-relations/:id')
  @UseGuards(ThemesEditorGuard)
  updateRelation(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() request: ThemesAuthenticatedRequest
  ) { return this.themes.updateRelation(id,body,actor(request)); }


  @Post('admin/theme-relations/:id/submit')
  @UseGuards(ThemesEditorGuard)
  submitRelation(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.submitRelation(id,actor(request));
  }

  @Post('admin/theme-relations/:id/approve')
  @UseGuards(ThemesReviewerGuard)
  approveRelation(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.approveRelation(id,actor(request));
  }

  @Post('admin/theme-relations/:id/reject')
  @UseGuards(ThemesReviewerGuard)
  rejectRelation(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.rejectRelation(id,body,actor(request));
  }

  @Post('admin/theme-relations/:id/supersede')
  @UseGuards(ThemesReviewerGuard)
  supersedeRelation(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() request: ThemesAuthenticatedRequest
  ) { return this.themes.supersedeRelation(id,body,actor(request)); }

  @Post('admin/themes/:id/relations')
  @UseGuards(ThemesEditorGuard)
  addRelation(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() request: ThemesAuthenticatedRequest
  ) {
    return this.themes.addRelation(id, body, actor(request));
  }

  @Post('admin/themes/:id/retire')
  @UseGuards(ThemesAdminGuard)
  retireTheme(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.retireTheme(id, actor(request));
  }

  @Post('admin/themes/:id/submit')
  @UseGuards(ThemesEditorGuard)
  submitTheme(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.submit(id, actor(request));
  }

  @Post('admin/themes/:id/approve')
  @UseGuards(ThemesReviewerGuard)
  approveTheme(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.approveTheme(id, actor(request));
  }

  @Get('admin/theme-assignments/:id')
  @UseGuards(ThemesEditorGuard)
  getAssignment(@Param('id', new ParseUUIDPipe()) id: string) { return this.themes.getAssignment(id); }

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
    return this.themes.createAssignment(body, actor(request));
  }


  @Patch('admin/theme-assignments/:id')
  @UseGuards(ThemesEditorGuard)
  updateAssignment(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() request: ThemesAuthenticatedRequest
  ) { return this.themes.updateAssignment(id,body,actor(request)); }

  @Post('admin/theme-assignments/:id/supersede')
  @UseGuards(ThemesReviewerGuard)
  supersedeAssignment(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() request: ThemesAuthenticatedRequest
  ) { return this.themes.supersedeAssignment(id,body,actor(request)); }

  @Post('admin/theme-assignments/:id/submit')
  @UseGuards(ThemesEditorGuard)
  submitAssignment(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.submitAssignment(id, actor(request));
  }

  @Post('admin/theme-assignments/:id/reject')
  @UseGuards(ThemesReviewerGuard)
  rejectAssignment(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() request: ThemesAuthenticatedRequest
  ) {
    return this.themes.rejectAssignment(id, actor(request), body);
  }

  @Post('admin/theme-assignments/:id/approve')
  @UseGuards(ThemesReviewerGuard)
  approveAssignment(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: ThemesAuthenticatedRequest) {
    return this.themes.approveAssignment(id, actor(request));
  }
}
