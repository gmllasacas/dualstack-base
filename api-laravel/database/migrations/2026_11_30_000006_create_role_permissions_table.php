<?php

use App\Database\PortableSchema;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $schema = Schema::connection($this->getConnection());
        $driver = $schema->getConnection()->getDriverName();

        $schema->create('role_permissions', function (Blueprint $table) use ($driver): void {
            $table->uuid('role_id');
            $table->uuid('permission_id');
            PortableSchema::timestamp($table, 'created_at', $driver);

            $table->primary(['role_id', 'permission_id']);
            $table->foreign('role_id', 'FK_role_permissions_role_id')
                ->references('id')
                ->on('roles')
                ->cascadeOnDelete();
            $table->foreign('permission_id', 'FK_role_permissions_permission_id')
                ->references('id')
                ->on('permissions')
                ->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::connection($this->getConnection())->dropIfExists('role_permissions');
    }
};
