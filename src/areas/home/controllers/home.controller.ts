import { Controller, Get, Optional, Req, Render } from '@nestjs/common';
import { Request } from 'express';
import { CatalogService } from '../../food-catalog/services/catalog.service';
import { FoodScoreService } from '../../food-catalog/services/food-score.service';
import { DocumentService } from '../../food-safety/services/document.service';
import { PreferenceService } from '../../personal-food/services/preference.service';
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
  ) { }

  /**
   * Home Landing Page: Central platform hub presenting core pillars,
   * live transparency metrics, interactive quick-verifier, and featured catalog foods.
   */
  @Get()
  @Render('areas/home/views/index')
  async getHomePage(@Req() req: Request) {
    const user = req.session?.user || null;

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
    ]);

    const { items: featuredProducts, total: totalProducts } = catalogPage;
    const manufacturerDocsCount = userDocs.length;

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
      },
      roleInsights: {
        manufacturerDocsCount,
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
