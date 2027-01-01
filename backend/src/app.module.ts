import { Module, ValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AssetsModule } from './assets/assets.module';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { RequestGuard } from './common/request.guard';
import { CoreModule } from './core/core.module';
import { GuildsModule } from './guilds/guilds.module';
import { HealthModule } from './health/health.module';
import { HttpMetricsInterceptor } from './metrics/http-metrics.interceptor';
import { MetricsModule } from './metrics/metrics.module';
import { TemplatesModule } from './templates/templates.module';
import { WelcomeModule } from './welcome/welcome.module';
import { RealtimeModule } from './realtime/realtime.module';
import { EconomyModule } from './economy/economy.module';

@Module({
  imports: [
    CoreModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    AdminModule,
    AuthModule,
    GuildsModule,
    EconomyModule,
    WelcomeModule,
    AssetsModule,
    TemplatesModule,
    HealthModule,
    MetricsModule,
    RealtimeModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: RequestGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    {
      provide: APP_PIPE,
      useFactory: () => new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useExisting: HttpMetricsInterceptor },
  ],
})
export class AppModule {}
