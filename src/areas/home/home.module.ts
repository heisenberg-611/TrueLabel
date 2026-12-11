import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HomeController } from './controllers/home.controller';
import { User } from '../identity/models/user.entity';
import { FoodCatalogModule } from '../food-catalog/food-catalog.module';
import { FoodSafetyModule } from '../food-safety/food-safety.module';
import { PersonalFoodModule } from '../personal-food/personal-food.module';
import { CommunityModule } from '../community/community.module';
import { AdminModule } from '../admin/admin.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([User]),
    FoodCatalogModule,
    FoodSafetyModule,
    PersonalFoodModule,
    CommunityModule,
    AdminModule,
  ],
  controllers: [HomeController],
})
export class HomeModule {}
