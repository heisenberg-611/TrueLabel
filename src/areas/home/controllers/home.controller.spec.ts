import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { HomeController } from './home.controller';
import { User } from '../../identity/models/user.entity';
import { CatalogService } from '../../food-catalog/services/catalog.service';
import { DocumentService } from '../../food-safety/services/document.service';
import { BatchService } from '../../food-safety/services/batch.service';
import { PreferenceService } from '../../personal-food/services/preference.service';
import { ReportService } from '../../community/services/report.service';
import { CommunityService } from '../../community/services/community.service';
import { RuleManagementService } from '../../admin/services/rule-management.service';

describe('HomeController', () => {
  let controller: HomeController;
  let catalogService: jest.Mocked<Partial<CatalogService>>;
  let documentService: jest.Mocked<Partial<DocumentService>>;
  let batchService: jest.Mocked<Partial<BatchService>>;
  let preferenceService: jest.Mocked<Partial<PreferenceService>>;
  let reportService: jest.Mocked<Partial<ReportService>>;
  let communityService: jest.Mocked<Partial<CommunityService>>;
  let ruleManagementService: jest.Mocked<Partial<RuleManagementService>>;
  let userRepo: { count: jest.Mock };

  const mockProduct = {
    id: 1,
    name: 'Organic Oat Milk',
    brand: 'OatField',
    barcode: '8901234567890',
    category: 'Beverages',
    qualityScore: 92,
    ingredients: [],
    nutritionFacts: [],
    status: 'active' as const,
  };

  beforeEach(async () => {
    catalogService = {
      searchAndFilter: jest.fn().mockResolvedValue({
        items: [mockProduct],
        total: 1,
        page: 1,
        totalPages: 1,
      }),
      getFilterOptions: jest.fn().mockResolvedValue({
        categories: ['Beverages', 'Dairy & Plant Milks'],
        dietaryTags: ['Vegan', 'Gluten-Free'],
      }),
      findByManufacturer: jest.fn().mockResolvedValue([]),
      buildDossierSpecimen: jest.fn().mockReturnValue({
        product: mockProduct,
        tierInfo: {
          score: 92,
          tierNumber: 1,
          tierLabel: 'Tier 1 · Superior Transparency',
          badgeLabel: 'Verified High Standard',
          badgeClass: 'score-badge-high',
          textColorClass: 'text-emerald-700 dark:text-emerald-400',
          tierColorClass: 'text-emerald-800 dark:text-emerald-300',
          badgeBgClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
          isHigh: true,
          isMid: false,
          isLow: false,
        },
        additivesSummary: {
          label: '0 Detected (Clean Label)',
          count: 0,
          status: 'safe',
          badgeClass: 'text-emerald-700 bg-emerald-50',
        },
        allergensSummary: {
          label: '0 Declared (Clean Formulation)',
          count: 0,
          status: 'safe',
          badgeClass: 'text-emerald-700 bg-emerald-50',
        },
        sugarSummary: {
          label: '2.8g / 100ml (Low Density)',
          amount: 2.8,
          status: 'safe',
          colorClass: 'text-emerald-700 font-mono font-bold',
        },
        nationalLicence: 'BSTI-FOOD-2024-001 (Valid)',
        ingredients: [],
      } as any),
    };

    documentService = {
      getStatistics: jest.fn().mockResolvedValue({
        total: 5,
        pending: 1,
        approved: 4,
        rejected: 0,
        expiringSoon: 0,
      }),
      getDocuments: jest.fn().mockResolvedValue([]),
      getSampleLicences: jest.fn().mockResolvedValue([
        { id: 1, licenceNumber: 'BSTI-FOOD-2024-001', companyName: 'OatLand Organics Ltd.', authority: 'BSTI', status: 'valid' } as any,
      ]),
      findLicenceForCompany: jest.fn().mockResolvedValue(null),
    };

    batchService = {
      getBatchesPaginated: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        page: 1,
        limit: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      }),
      getStatistics: jest.fn().mockResolvedValue({
        total: 10,
        active: 8,
        expired: 1,
        recalled: 1,
        suspicious: 0,
      }),
    };

    preferenceService = {
      findByUserId: jest.fn().mockResolvedValue(null),
      evaluateProductConflict: jest.fn().mockReturnValue(null),
    };

    reportService = {
      getQuickStats: jest.fn().mockResolvedValue({
        total: 6,
        pending: 2,
        investigating: 1,
        resolved: 2,
        dismissed: 1,
        batchClusters: 1,
      }),
    };

    communityService = {
      countOpenExpertQuestions: jest.fn().mockResolvedValue(3),
      countPendingFlags: jest.fn().mockResolvedValue(2),
    };

    ruleManagementService = {
      getQuickStats: jest.fn().mockResolvedValue({
        total: 40,
        active: 36,
        inactive: 4,
        safe: 18,
        caution: 12,
        warning: 10,
        allergens: 9,
      }),
    };

    userRepo = {
      count: jest.fn().mockResolvedValue(24),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [HomeController],
      providers: [
        { provide: CatalogService, useValue: catalogService },
        { provide: DocumentService, useValue: documentService },
        { provide: PreferenceService, useValue: preferenceService },
        { provide: BatchService, useValue: batchService },
        { provide: ReportService, useValue: reportService },
        { provide: CommunityService, useValue: communityService },
        { provide: RuleManagementService, useValue: ruleManagementService },
        { provide: getRepositoryToken(User), useValue: userRepo },
      ],
    }).compile();

    controller = module.get<HomeController>(HomeController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('getHomePage', () => {
    it('should return featured products and stats for guest visitor', async () => {
      const mockReq: any = { session: {} };

      const result = await controller.getHomePage(mockReq);

      expect(result).toBeDefined();
      expect(result.title).toContain('TrueLabel');
      expect(result.activeNav).toBe('home');
      expect(result.featuredProducts).toHaveLength(1);
      expect(result.leadProduct).toBeDefined();
      expect(result.dossierScoreMeter.tierIndex).toBe(5);
      expect(result.exploreCategories).toHaveLength(2);
      expect(result.stats.products).toBe(1);
      expect(result.stats.documents).toBe(5);
      expect(catalogService.searchAndFilter).toHaveBeenCalledWith({ limit: 5 });
      expect(catalogService.searchAndFilter).toHaveBeenCalledWith({ sort: 'score_desc', limit: 6 });
      expect(result.topAuditedProducts).toHaveLength(1);
      expect(result.topAuditedProducts[0].scoreMeter.tierIndex).toBe(5);
      expect(documentService.getStatistics).toHaveBeenCalled();
      expect(preferenceService.findByUserId).not.toHaveBeenCalled();
    });

    it('should annotate featured products with conflict evaluation when user is logged in', async () => {
      const mockUser = { id: 10, email: 'consumer@test.demo', role: 'consumer', name: 'Test Consumer' };
      const mockProfile = { id: 5, userId: 10, allergies: ['Peanut'], dietaryTags: ['Vegan'] };
      const mockConflict = { hasAllergenConflict: false, isSafeForUser: true, profileConfigured: true };

      preferenceService.findByUserId = jest.fn().mockResolvedValue(mockProfile);
      preferenceService.evaluateProductConflict = jest.fn().mockReturnValue(mockConflict);

      const mockReq: any = { session: { user: mockUser } };

      const result = await controller.getHomePage(mockReq);

      expect(preferenceService.findByUserId).toHaveBeenCalledWith(10);
      expect(catalogService.searchAndFilter).toHaveBeenCalledWith({ limit: 50 });
      expect(preferenceService.evaluateProductConflict).toHaveBeenCalledWith(mockProfile, mockProduct);
      expect(result.featuredProducts[0].userConflict).toEqual(mockConflict);
      expect(result.roleInsights.userSafeProductsCount).toBe(1);
      expect(result.roleInsights.userAllergenConflictsCount).toBe(0);
      expect(result.roleInsights.userScreenedProductsCount).toBe(1);
      expect(result.user).toEqual(mockUser);
    });

    it('should count both allergen and dietary conflicts inside Flagged while keeping Safe Foods accurate', async () => {
      const mockUser = { id: 10, email: 'consumer@test.demo', role: 'consumer', name: 'Test Consumer' };
      const mockProfile = { id: 5, userId: 10, allergies: ['Peanut'], dietaryPreferences: ['Vegan'] };
      const pSafe = { ...mockProduct, id: 1, name: 'Oat Milk' };
      const pAllergen = { ...mockProduct, id: 2, name: 'Peanut Butter' };
      const pDietary = { ...mockProduct, id: 3, name: 'Dal Makhani' };

      (catalogService.searchAndFilter as jest.Mock).mockResolvedValue({
        items: [pSafe, pAllergen, pDietary],
        total: 3,
        page: 1,
        totalPages: 1,
      });
      preferenceService.findByUserId = jest.fn().mockResolvedValue(mockProfile);
      preferenceService.evaluateProductConflict = jest.fn().mockImplementation((_prof, prod) => {
        if (prod.id === 1) return { hasAllergenConflict: false, hasDietaryConflict: false, isSafeForUser: true };
        if (prod.id === 2) return { hasAllergenConflict: true, hasDietaryConflict: false, isSafeForUser: false };
        return { hasAllergenConflict: false, hasDietaryConflict: true, isSafeForUser: false };
      });

      const result = await controller.getHomePage({ session: { user: mockUser } } as any);

      expect(result.roleInsights.userSafeProductsCount).toBe(1);
      expect(result.roleInsights.userAllergenConflictsCount).toBe(2);
      expect(result.roleInsights.userScreenedProductsCount).toBe(3);
    });

    it('should query manufacturer documents, products, batches, and statutory licence when manufacturer user is logged in', async () => {
      const mockMfgUser = { id: 2, email: 'manufacturer@test.demo', role: 'manufacturer', name: 'PureHarvest & Aarong Dairy' };
      const mockLicence = {
        id: 2,
        licenceNumber: 'BSTI-DAIRY-2024-0091',
        companyName: 'PureHarvest & Aarong Dairy',
        authority: 'BSTI',
        status: 'valid',
      };
      documentService.getDocuments = jest.fn().mockResolvedValue([
        { id: 101, status: 'approved', isExpiringSoon: false },
        { id: 102, status: 'approved', isExpiringSoon: true },
        { id: 103, status: 'pending', isExpiringSoon: false },
        { id: 104, status: 'rejected', isExpiringSoon: false },
      ] as any);
      documentService.findLicenceForCompany = jest.fn().mockResolvedValue(mockLicence as any);
      catalogService.findByManufacturer = jest.fn().mockResolvedValue([
        { id: 1, name: 'Milk', status: 'active', qualityScore: 91 },
        { id: 2, name: 'Yogurt', status: 'active', qualityScore: 95 },
        { id: 3, name: 'Banned Spice', status: 'banned', qualityScore: 28 },
      ] as any);
      batchService.getBatchesPaginated = jest.fn().mockResolvedValue({
        items: [],
        total: 4,
        page: 1,
        limit: 1,
        totalPages: 4,
        hasNextPage: true,
        hasPrevPage: false,
      });

      const mockReq: any = { session: { user: mockMfgUser } };

      const result = await controller.getHomePage(mockReq);

      expect(documentService.getDocuments).toHaveBeenCalledWith({ manufacturerId: 2 });
      expect(catalogService.findByManufacturer).toHaveBeenCalledWith(2);
      expect(batchService.getBatchesPaginated).toHaveBeenCalledWith({ limit: 1 }, { manufacturerId: 2 });
      expect(documentService.findLicenceForCompany).toHaveBeenCalledWith('PureHarvest & Aarong Dairy');
      expect(result.roleInsights.manufacturerDocsCount).toBe(4);
      expect(result.roleInsights.manufacturerApprovedDocsCount).toBe(2);
      expect(result.roleInsights.manufacturerPendingDocsCount).toBe(1);
      expect(result.roleInsights.manufacturerRejectedDocsCount).toBe(1);
      expect(result.roleInsights.manufacturerExpiringDocsCount).toBe(1);
      expect(result.roleInsights.manufacturerHasApprovedDoc).toBe(true);
      expect(result.roleInsights.manufacturerProductsCount).toBe(3);
      expect(result.roleInsights.manufacturerActiveProductsCount).toBe(2);
      expect(result.roleInsights.manufacturerBannedProductsCount).toBe(1);
      expect(result.roleInsights.manufacturerAvgScore).toBe(93);
      expect(result.roleInsights.manufacturerBatchesCount).toBe(4);
      expect(result.roleInsights.manufacturerLicence).toEqual(mockLicence);
      expect(result.user).toEqual(mockMfgUser);
    });

    it('should report accreditation pending and null licence when manufacturer has no approved docs or licence match', async () => {
      const mockMfgUser = { id: 99, email: 'new@test.demo', role: 'manufacturer', name: 'New Brand Co' };
      documentService.getDocuments = jest.fn().mockResolvedValue([
        { id: 201, status: 'pending', isExpiringSoon: false },
      ] as any);
      documentService.findLicenceForCompany = jest.fn().mockResolvedValue(null);
      catalogService.findByManufacturer = jest.fn().mockResolvedValue([]);

      const result = await controller.getHomePage({ session: { user: mockMfgUser } } as any);

      expect(result.roleInsights.manufacturerHasApprovedDoc).toBe(false);
      expect(result.roleInsights.manufacturerApprovedDocsCount).toBe(0);
      expect(result.roleInsights.manufacturerPendingDocsCount).toBe(1);
      expect(result.roleInsights.manufacturerProductsCount).toBe(0);
      expect(result.roleInsights.manufacturerAvgScore).toBeNull();
      expect(result.roleInsights.manufacturerLicence).toBeNull();
    });

    it('should query inspector audit, complaint, batch, and expert queue telemetry when inspector is logged in', async () => {
      const mockInspector = { id: 12, email: 'inspector@test.demo', role: 'inspector', name: 'Dr. Marcus Vance' };

      const result = await controller.getHomePage({ session: { user: mockInspector } } as any);

      expect(reportService.getQuickStats).toHaveBeenCalled();
      expect(batchService.getStatistics).toHaveBeenCalled();
      expect(communityService.countOpenExpertQuestions).toHaveBeenCalled();
      expect(result.stats.pendingDocs).toBe(1);
      expect(result.stats.approvedDocs).toBe(4);
      expect(result.stats.rejectedDocs).toBe(0);
      expect(result.stats.expiringDocs).toBe(0);
      expect(result.roleInsights.inspectorOpenComplaintsCount).toBe(3);
      expect(result.roleInsights.inspectorFlaggedBatchesCount).toBe(1);
      expect(result.roleInsights.inspectorExpertQuestionsCount).toBe(3);
    });

    it('should query admin governance telemetry when admin is logged in', async () => {
      const mockAdmin = { id: 1, email: 'admin@test.demo', role: 'admin', name: 'System Admin' };
      (catalogService as any).countAll = jest.fn().mockResolvedValue({
        active: 25,
        archived: 2,
        banned: 3,
        total: 30,
      });

      const result = await controller.getHomePage({ session: { user: mockAdmin } } as any);

      expect(userRepo.count).toHaveBeenCalled();
      expect((catalogService as any).countAll).toHaveBeenCalled();
      expect(ruleManagementService.getQuickStats).toHaveBeenCalled();
      expect(reportService.getQuickStats).toHaveBeenCalled();
      expect(communityService.countPendingFlags).toHaveBeenCalled();
      expect(result.roleInsights.adminUsersCount).toBe(24);
      expect(result.roleInsights.adminActiveRulesCount).toBe(36);
      expect(result.roleInsights.adminTotalRulesCount).toBe(40);
      expect(result.roleInsights.adminBannedProductsCount).toBe(3);
      expect(result.roleInsights.adminArchivedProductsCount).toBe(2);
      expect(result.roleInsights.adminOpenComplaintsCount).toBe(3);
      expect(result.roleInsights.adminPendingFlagsCount).toBe(2);
    });
  });

  describe('Static & Policy Public Pages', () => {
    const mockReq: any = { session: { user: { id: 1, name: 'Alice' } } };

    it('should render terms page with proper title and activeNav', () => {
      const result = controller.getTermsPage(mockReq);
      expect(result.title).toContain('Terms of Service');
      expect(result.activeNav).toBe('terms');
      expect(result.user).toEqual(mockReq.session.user);
    });

    it('should render privacy policy page with proper title and activeNav', () => {
      const result = controller.getPrivacyPage(mockReq);
      expect(result.title).toContain('Privacy Policy');
      expect(result.activeNav).toBe('privacy');
      expect(result.user).toEqual(mockReq.session.user);
    });

    it('should render cache and cookie policy page with proper title and activeNav', () => {
      const result = controller.getCachePolicyPage(mockReq);
      expect(result.title).toContain('Cache, Cookies');
      expect(result.activeNav).toBe('cache-policy');
      expect(result.user).toEqual(mockReq.session.user);
    });

    it('should render about page with proper title and activeNav', () => {
      const result = controller.getAboutPage(mockReq);
      expect(result.title).toContain('About TrueLabel');
      expect(result.activeNav).toBe('about');
      expect(result.user).toEqual(mockReq.session.user);
    });

    it('should render contact and inquiries page with proper title and activeNav', () => {
      const result = controller.getContactPage(mockReq);
      expect(result.title).toContain('Contact & Regulatory');
      expect(result.activeNav).toBe('contact');
      expect(result.user).toEqual(mockReq.session.user);
    });
  });
});
