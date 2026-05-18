import { Module } from '@nestjs/common';

import { ApplicationModule } from '../application/application.module';
import { AuthController } from './http/auth/auth.controller';
import { AuthCookieService } from './http/auth-cookie.service';

@Module({
  imports: [ApplicationModule],
  controllers: [AuthController],
  providers: [AuthCookieService],
})
export class PresentationModule {}
