import { IsOptional, IsString, IsNumber, IsIn } from 'class-validator';
import { Transform } from 'class-transformer';

export const CATALOG_SORT_OPTIONS = [
  'newest',
  'score_desc',
  'score_asc',
  'name_asc',
] as const;
export type CatalogSortOption = (typeof CATALOG_SORT_OPTIONS)[number];

export const CATALOG_SAFETY_OPTIONS = ['safe', 'flagged'] as const;
export type CatalogSafetyOption = (typeof CATALOG_SAFETY_OPTIONS)[number];

function toOptionalNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || String(value).trim() === '') {
    return undefined;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : undefined;
}

function toOptionalSort(value: unknown): CatalogSortOption | undefined {
  if (value === undefined || value === null || String(value).trim() === '') {
    return undefined;
  }
  return String(value).trim() as CatalogSortOption;
}

function toOptionalSafety(value: unknown): CatalogSafetyOption | undefined {
  if (value === undefined || value === null || String(value).trim() === '') {
    return undefined;
  }
  return String(value).trim() as CatalogSafetyOption;
}

export class SearchFoodProductDto {
  @IsOptional()
  @IsString()
  q?: string; // Query: matches name, brand, or barcode

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  status?: string; // e.g. 'all', 'active', 'archived', 'banned'

  @IsOptional()
  @IsString()
  tag?: string; // dietary tag (e.g. vegan, halal, gluten-free)

  @IsOptional()
  @Transform(({ value }) => toOptionalSort(value))
  @IsIn(CATALOG_SORT_OPTIONS)
  sort?: CatalogSortOption;

  @IsOptional()
  @Transform(({ value }) => toOptionalSafety(value))
  @IsIn(CATALOG_SAFETY_OPTIONS)
  safety?: CatalogSafetyOption;

  @IsOptional()
  @Transform(({ value }) => toOptionalNumber(value))
  @IsNumber()
  minScore?: number;

  @IsOptional()
  @Transform(({ value }) => toOptionalNumber(value))
  @IsNumber()
  page?: number = 1;

  @IsOptional()
  @Transform(({ value }) => toOptionalNumber(value))
  @IsNumber()
  limit?: number = 12;
}
