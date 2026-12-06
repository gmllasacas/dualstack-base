<?php

use App\Http\Controllers\Api\V1\AuditLogController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\ClientController;
use App\Http\Controllers\Api\V1\ConfigurationController;
use App\Http\Controllers\Api\V1\HealthController;
use App\Http\Controllers\Api\V1\PermissionController;
use App\Http\Controllers\Api\V1\ReportController;
use App\Http\Controllers\Api\V1\RoleController;
use App\Http\Controllers\Api\V1\StatusesController;
use App\Http\Controllers\Api\V1\UserController;
use Illuminate\Support\Facades\Route;

Route::middleware('throttle:api-global')->group(function (): void {
    // Public routes
    Route::get('/health', [HealthController::class, 'show']);
    Route::get('/configuration/public', [ConfigurationController::class, 'public']);
    Route::get('/configuration/assets/{filename}', [ConfigurationController::class, 'asset']);
    Route::get('/auth/avatars/{filename}', [AuthController::class, 'avatar']);
    Route::post('/auth/login', [AuthController::class, 'login'])->middleware('throttle:auth-login');
    Route::post('/auth/refresh', [AuthController::class, 'refresh'])->middleware(['csrf.origin', 'throttle:auth-refresh']);

    // Authenticated routes (Bearer HS256 JWT + DB token_version/status check)
    Route::middleware('jwt.auth')->group(function (): void {
        Route::get('/statuses', [StatusesController::class, 'index']);

        Route::post('/auth/logout', [AuthController::class, 'logout'])->middleware('csrf.origin');
        Route::get('/auth/me', [AuthController::class, 'me']);
        Route::patch('/auth/me', [AuthController::class, 'updateProfile']);
        Route::patch('/auth/me/email', [AuthController::class, 'changeEmail']);
        Route::get('/auth/me/activity', [AuthController::class, 'myActivity']);
        Route::patch('/auth/me/password', [AuthController::class, 'changePassword']);
        Route::post('/auth/me/avatar', [AuthController::class, 'uploadAvatar']);
        Route::delete('/auth/me/avatar', [AuthController::class, 'removeAvatar']);

        // Permissions & Roles (RBAC)
        Route::get('/permissions', [PermissionController::class, 'index'])->middleware('permission:roles:read');
        Route::get('/roles', [RoleController::class, 'index'])->middleware('permission:roles:read');
        Route::get('/roles/{id}', [RoleController::class, 'show'])->middleware('permission:roles:read');
        Route::post('/roles', [RoleController::class, 'store'])->middleware('permission:roles:create');
        Route::patch('/roles/{id}', [RoleController::class, 'update'])->middleware('permission:roles:update');
        Route::delete('/roles/{id}', [RoleController::class, 'destroy'])->middleware('permission:roles:delete');

        // Users
        Route::get('/users', [UserController::class, 'index'])->middleware('permission:users:read');
        Route::get('/users/{id}', [UserController::class, 'show'])->middleware('permission:users:read');
        Route::post('/users', [UserController::class, 'store'])->middleware('permission:users:create');
        Route::patch('/users/{id}', [UserController::class, 'update'])->middleware('permission:users:update');
        Route::put('/users/{id}/roles', [UserController::class, 'assignRoles'])->middleware('permission:users:update');
        Route::delete('/users/{id}', [UserController::class, 'destroy'])->middleware('permission:users:delete');

        // Clients (Reference CRUD Blueprint)
        Route::get('/clients', [ClientController::class, 'index'])->middleware('permission:clients:read');
        Route::get('/clients/{id}', [ClientController::class, 'show'])->middleware('permission:clients:read');
        Route::post('/clients', [ClientController::class, 'store'])->middleware('permission:clients:create');
        Route::patch('/clients/{id}', [ClientController::class, 'update'])->middleware('permission:clients:update');
        Route::delete('/clients/{id}', [ClientController::class, 'destroy'])->middleware('permission:clients:delete');

        // Audit Logs (Read-Only)
        Route::get('/audit-logs', [AuditLogController::class, 'index'])->middleware('permission:audit:read');
        Route::get('/audit-logs/{id}', [AuditLogController::class, 'show'])->middleware('permission:audit:read');

        // Reports & Exports
        Route::get('/reports/summary', [ReportController::class, 'summary'])->middleware('permission:reports:read');
        Route::get('/reports/exports', [ReportController::class, 'indexExports'])->middleware('permission:reports:read');
        Route::post('/reports/exports', [ReportController::class, 'storeExport'])
            ->middleware(['permission:reports:export', 'throttle:reports-export']);
        Route::get('/reports/exports/{id}', [ReportController::class, 'showExport'])->middleware('permission:reports:read');
        Route::get('/reports/exports/{id}/download', [ReportController::class, 'downloadExport'])
            ->middleware('permission:reports:export');

        // Configuration
        Route::get('/configuration', [ConfigurationController::class, 'index'])
            ->middleware('permission:configuration:read');
        Route::put('/configuration', [ConfigurationController::class, 'update'])
            ->middleware('permission:configuration:update');
        Route::post('/configuration/logo', [ConfigurationController::class, 'uploadLogo'])
            ->middleware('permission:configuration:update');
        Route::post('/configuration/icon', [ConfigurationController::class, 'uploadIcon'])
            ->middleware('permission:configuration:update');
        Route::post('/configuration/login-image', [ConfigurationController::class, 'uploadLoginImage'])
            ->middleware('permission:configuration:update');
    });
});
