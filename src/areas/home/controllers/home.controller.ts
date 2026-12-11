import { Controller, Get, Optional, Req, Render } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Request } from 'express';
import { Repository } from 'typeorm';
import { User } from '../../identity/models/user.entity';
import { CatalogService } from '../../food-catalog/services/catalog.service';
import { FoodScoreService } from '../../food-catalog/services/food-score.service';
import { DocumentService } from '../../food-safety/services/document.service';
import { BatchService } from '../../food-safety/services/batch.service';
import { PreferenceService } from '../../personal-food/services/preference.service';
import { ReportService } from '../../community/services/report.service';
import { CommunityService } from '../../community/services/community.service';
import { RuleManagementService } from '../../admin/services/rule-management.service';
import {
  buildScoreMeterViewModel,
  mapCategoryIcon,
} from '../../food-catalog/services/score-presentation.helper';

@Controller()
export class HomeController {
  constructor(
    private readonly catalogService: CatalogService,
    private readonly documentService: DocumentService,
    private readonly preferenceService: PreferenceService,
    @Optional() private readonly foodScoreService?: FoodScoreService,
    @Optional() private readonly batchService?: BatchService,
    @Optional() private readonly reportService?: ReportService,
    @Optional() private readonly communityService?: CommunityService,
    @Optional() private readonly ruleManagementService?: RuleManagementService,
    @Optional()
    @InjectRepository(User)
    private readonly userRepo?: Repository<User>,
  ) { }

  /**
   * Home Landing Page: Central platform hub presenting core pillars,
   * live transparency metrics, interactive quick-verifier, and featured catalog foods.
   */
  @Get()
  @Render('areas/home/views/index')
  async getHomePage(@Req() req: Request) {
    const user = req.session?.user || null;
    const isManufacturer = user?.role === 'manufacturer';
    const isInspector = user?.role === 'inspector';
    const isAdmin = user?.role === 'admin';

    // Execute all homepage data & user-specific lookups in a single concurrent wave
    const [
      catalogPage,
      topScoredPage,
      docStats,
      sampleLicences,
      filterOptions,
      scoringConfig,
      userProfile,
      userDocs,
      manufacturerProducts,
      manufacturerBatchesResult,
      matchedLicenceDirect,
      reportQuickStats,
      globalBatchStats,
      expertQuestionsCount,
      adminUsersCount,
      adminCatalogCounts,
      adminRuleStats,
      adminPendingFlagsCount,
    ] = await Promise.all([
      this.catalogService.searchAndFilter({ limit: 5 }),
      this.catalogService.searchAndFilter({ sort: 'score_desc', limit: 6 }),
      this.documentService.getStatistics(),
      this.documentService.getSampleLicences(6),
      this.catalogService.getFilterOptions(),
      this.foodScoreService
        ? this.foodScoreService.getActiveConfig()
        : Promise.resolve(null),
      user?.role === 'consumer'
        ? this.preferenceService.findByUserId(user.id)
        : Promise.resolve(null),
      user && (user.role === 'manufacturer' || user.role === 'admin')
        ? this.documentService.getDocuments({ manufacturerId: user.id })
        : Promise.resolve([]),
      isManufacturer && typeof this.catalogService.findByManufacturer === 'function'
        ? this.catalogService.findByManufacturer(user.id)
        : Promise.resolve([]),
      isManufacturer &&
      this.batchService &&
      typeof this.batchService.getBatchesPaginated === 'function'
        ? this.batchService.getBatchesPaginated({ limit: 1 }, { manufacturerId: user.id })
        : Promise.resolve(null),
      isManufacturer &&
      user?.name &&
      typeof (this.documentService as any).findLicenceForCompany === 'function'
        ? (this.documentService as any).findLicenceForCompany(user.name)
        : Promise.resolve(null),
      (isInspector || isAdmin) &&
      this.reportService &&
      typeof this.reportService.getQuickStats === 'function'
        ? this.reportService.getQuickStats()
        : Promise.resolve(null),
      isInspector &&
      this.batchService &&
      typeof this.batchService.getStatistics === 'function'
        ? this.batchService.getStatistics()
        : Promise.resolve(null),
      isInspector &&
      this.communityService &&
      typeof (this.communityService as any).countOpenExpertQuestions === 'function'
        ? (this.communityService as any).countOpenExpertQuestions()
        : Promise.resolve(0),
      isAdmin && this.userRepo && typeof this.userRepo.count === 'function'
        ? this.userRepo.count()
        : Promise.resolve(0),
      isAdmin && typeof (this.catalogService as any).countAll === 'function'
        ? (this.catalogService as any).countAll()
        : Promise.resolve(null),
      isAdmin &&
      this.ruleManagementService &&
      typeof this.ruleManagementService.getQuickStats === 'function'
        ? this.ruleManagementService.getQuickStats()
        : Promise.resolve(null),
      isAdmin &&
      this.communityService &&
      typeof (this.communityService as any).countPendingFlags === 'function'
        ? (this.communityService as any).countPendingFlags()
        : Promise.resolve(0),
    ]);

    const { items: featuredProducts, total: totalProducts } = catalogPage;
    const manufacturerDocsCount = userDocs.length;
    const manufacturerApprovedDocsCount = userDocs.filter((d) => d.status === 'approved').length;
    const manufacturerPendingDocsCount = userDocs.filter((d) => d.status === 'pending').length;
    const manufacturerRejectedDocsCount = userDocs.filter((d) => d.status === 'rejected').length;
    const manufacturerExpiringDocsCount = userDocs.filter((d) =>
      Boolean((d as any).isExpiringSoon),
    ).length;
    const manufacturerHasApprovedDoc = manufacturerApprovedDocsCount > 0;

    const manufacturerProductsCount = manufacturerProducts.length;
    const manufacturerActiveProducts = manufacturerProducts.filter((p) => p.status === 'active');
    const manufacturerActiveProductsCount = manufacturerActiveProducts.length;
    const manufacturerBannedProductsCount = manufacturerProducts.filter(
      (p) => p.status === 'banned',
    ).length;
    const scoreSourceProducts =
      manufacturerActiveProducts.length > 0 ? manufacturerActiveProducts : manufacturerProducts;
    const manufacturerAvgScore =
      scoreSourceProducts.length > 0
        ? Math.round(
            scoreSourceProducts.reduce((sum, p) => sum + Number(p.qualityScore || 0), 0) /
              scoreSourceProducts.length,
          )
        : null;
    const manufacturerBatchesCount = manufacturerBatchesResult?.total ?? 0;

    const normalizedUserName = user?.name ? String(user.name).trim().toLowerCase() : '';
    const manufacturerLicence =
      matchedLicenceDirect ||
      (isManufacturer && normalizedUserName
        ? sampleLicences.find(
            (l) =>
              l.companyName.toLowerCase() === normalizedUserName ||
              l.companyName.toLowerCase().includes(normalizedUserName) ||
              normalizedUserName.includes(l.companyName.toLowerCase()),
          ) || null
        : null);

    // Annotate featured items with user's allergen/dietary conflict status & 5-tier score meter
    const annotatedFeatured = featuredProducts.map((prod) => {
      const conflict = userProfile
        ? this.preferenceService.evaluateProductConflict(userProfile, prod)
        : null;
      return {
        ...prod,
        userConflict: conflict,
        scoreMeter: buildScoreMeterViewModel(prod.qualityScore, prod.status),
      };
    });

    // Cached per-consumer Safe vs Flagged counts (24h TTL, event-invalidated on profile/product/rule edits)
    let userSafeProductsCount = 0;
    let userAllergenConflictsCount = 0;
    let userScreenedProductsCount = 0;

    if (user?.role === 'consumer') {
      const loadAllActive = async () =>
        typeof (this.catalogService as any).loadAllActiveCatalogProducts === 'function'
          ? (this.catalogService as any).loadAllActiveCatalogProducts()
          : (await this.catalogService.searchAndFilter({ limit: 50 })).items;

      if (typeof (this.preferenceService as any).getConsumerSafetySummary === 'function') {
        const safetySummary = await (this.preferenceService as any).getConsumerSafetySummary(
          user.id,
          loadAllActive,
          userProfile,
        );
        userSafeProductsCount = safetySummary.safeCount;
        userAllergenConflictsCount = safetySummary.flaggedCount;
        userScreenedProductsCount = safetySummary.screenedCount;
      } else if (userProfile) {
        const screenedProducts = await loadAllActive();
        const conflicts = screenedProducts.map((prod: any) =>
          this.preferenceService.evaluateProductConflict(userProfile, prod),
        );
        userSafeProductsCount = conflicts.filter((c: any) => Boolean(c?.isSafeForUser)).length;
        userAllergenConflictsCount = conflicts.filter((c: any) =>
          Boolean(c && (c.hasAllergenConflict || c.hasDietaryConflict || !c.isSafeForUser)),
        ).length;
        userScreenedProductsCount = conflicts.length;
      }
    }

    // Build authentic dynamic specimen dossier analysis for the hero highlight
    const dossierProduct = annotatedFeatured.length > 0 ? annotatedFeatured[0] : null;
    const dossierSpecimen = dossierProduct
      ? this.catalogService.buildDossierSpecimen(
        dossierProduct,
        sampleLicences.length > 0 ? sampleLicences[0].licenceNumber : undefined,
      )
      : null;
    const dossierScoreMeter = dossierProduct
      ? dossierProduct.scoreMeter
      : buildScoreMeterViewModel(92, 'active');

    const leadProduct = annotatedFeatured.length > 0 ? annotatedFeatured[0] : null;
    const secondaryProducts = annotatedFeatured.slice(1, 5);
    const topAuditedProducts = (topScoredPage?.items || [])
      .slice(0, 6)
      .map((prod) => ({
        ...prod,
        scoreMeter: buildScoreMeterViewModel(prod.qualityScore, prod.status),
      }));
    const exploreCategories = (filterOptions.categories || []).slice(0, 6).map((cat) => ({
      label: cat,
      iconPath: mapCategoryIcon(cat),
    }));

    const openComplaintsCount = reportQuickStats
      ? Number(reportQuickStats.pending || 0) + Number(reportQuickStats.investigating || 0)
      : 0;
    const inspectorFlaggedBatchesCount = globalBatchStats
      ? Number(globalBatchStats.recalled || 0) + Number(globalBatchStats.suspicious || 0)
      : 0;
    const inspectorExpertQuestionsCount = Number(expertQuestionsCount || 0);

    const resolvedAdminUsersCount = Number(adminUsersCount || 0);
    const adminActiveRulesCount = Number(adminRuleStats?.active || 0);
    const adminTotalRulesCount = Number(adminRuleStats?.total || 0);
    const adminBannedProductsCount = Number(adminCatalogCounts?.banned || 0);
    const adminArchivedProductsCount = Number(adminCatalogCounts?.archived || 0);
    const resolvedAdminPendingFlagsCount = Number(adminPendingFlagsCount || 0);

    return {
      title: 'TrueLabel — Food Quality, Safety & Diet Intelligence Platform',
      activeNav: 'home',
      featuredProducts: annotatedFeatured,
      leadProduct,
      secondaryProducts,
      topAuditedProducts,
      exploreCategories,
      dossierProduct,
      dossierSpecimen,
      dossierScoreMeter,
      sampleLicences,
      scoringConfig,
      quickCategories: filterOptions.categories.slice(0, 3),
      quickTags: filterOptions.dietaryTags.slice(0, 3),
      stats: {
        products: totalProducts,
        documents: docStats.total,
        approvedDocs: docStats.approved,
        pendingDocs: docStats.pending,
        rejectedDocs: docStats.rejected,
        expiringDocs: docStats.expiringSoon,
      },
      roleInsights: {
        manufacturerDocsCount,
        manufacturerApprovedDocsCount,
        manufacturerPendingDocsCount,
        manufacturerRejectedDocsCount,
        manufacturerExpiringDocsCount,
        manufacturerHasApprovedDoc,
        manufacturerProductsCount,
        manufacturerActiveProductsCount,
        manufacturerBannedProductsCount,
        manufacturerAvgScore,
        manufacturerBatchesCount,
        manufacturerLicence,
        inspectorOpenComplaintsCount: openComplaintsCount,
        inspectorFlaggedBatchesCount,
        inspectorExpertQuestionsCount,
        adminUsersCount: resolvedAdminUsersCount,
        adminActiveRulesCount,
        adminTotalRulesCount,
        adminBannedProductsCount,
        adminArchivedProductsCount,
        adminOpenComplaintsCount: openComplaintsCount,
        adminPendingFlagsCount: resolvedAdminPendingFlagsCount,
        userAllergenConflictsCount,
        userSafeProductsCount,
        userScreenedProductsCount,
      },
      user,
      userProfile,
    };
  }

  /**
   * Terms & Conditions Page
   */
  @Get('terms')
  @Render('areas/home/views/terms')
  getTermsPage(@Req() req: Request) {
    return {
      title: 'Terms of Service & Regulatory Compliance — TrueLabel',
      activeNav: 'terms',
      user: req.session?.user || null,
    };
  }

  /**
   * Privacy Policy & Personal Health Data Protection Page
   */
  @Get('privacy')
  @Render('areas/home/views/privacy')
  getPrivacyPage(@Req() req: Request) {
    return {
      title: 'Privacy Policy & Health Data Protection — TrueLabel',
      activeNav: 'privacy',
      user: req.session?.user || null,
    };
  }

  /**
   * Cache, Cookie & Storage Policy Page
   */
  @Get('cache-policy')
  @Render('areas/home/views/cache-policy')
  getCachePolicyPage(@Req() req: Request) {
    return {
      title: 'Cache, Cookies & Data Storage Policy — TrueLabel',
      activeNav: 'cache-policy',
      user: req.session?.user || null,
    };
  }

  /**
   * About TrueLabel & Public Standards Page
   */
  @Get('about')
  @Render('areas/home/views/about')
  getAboutPage(@Req() req: Request) {
    return {
      title: 'About TrueLabel & Public Quality Standards — TrueLabel',
      activeNav: 'about',
      user: req.session?.user || null,
    };
  }

  /**
   * Contact & Regulatory Inquiries Page
   */
  @Get('contact')
  @Render('areas/home/views/contact')
  getContactPage(@Req() req: Request) {
    return {
      title: 'Contact & Regulatory Inquiries — TrueLabel',
      activeNav: 'contact',
      user: req.session?.user || null,
    };
  }
}
