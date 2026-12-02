<?php

namespace Tests\Unit;

use App\Exceptions\ApiException;
use App\Services\JwtService;
use App\Support\AuthenticatedUser;
use App\Support\ErrorCodes;
use Firebase\JWT\JWT;
use Tests\TestCase;

class JwtServiceTest extends TestCase
{
    private function sampleUser(): AuthenticatedUser
    {
        return new AuthenticatedUser(
            id: '01900000-0000-7000-8000-000000000999',
            email: 'jwt.unit@example.com',
            firstName: 'Jwt',
            lastName: 'User',
            status: 'active',
            tokenVersion: 3,
            lastLoginAt: null,
            roles: ['viewer'],
            permissions: ['clients:read'],
        );
    }

    public function test_issues_and_decodes_hs256_claims_with_token_version(): void
    {
        config([
            'contract.jwt.algorithm' => 'HS256',
            'contract.jwt.secret' => 'unit-test-secret-key-at-least-32-chars',
            'contract.jwt.issuer' => 'app-api',
            'contract.jwt.audience' => 'app-web',
        ]);

        $service = new JwtService;
        $user = $this->sampleUser();
        $token = $service->issueAccessToken($user, 600);
        $claims = $service->decodeAccessToken($token);

        $this->assertSame($user->id, $claims['sub']);
        $this->assertSame($user->email, $claims['email']);
        $this->assertSame(3, $claims['tv']);
        $this->assertSame('app-api', $claims['iss']);
        $this->assertSame('app-web', $claims['aud']);
        $this->assertMatchesRegularExpression('/^[0-9a-f-]{36}$/', $claims['jti']);
    }

    public function test_maps_expired_token_to_token_expired_code(): void
    {
        config([
            'contract.jwt.algorithm' => 'HS256',
            'contract.jwt.secret' => 'unit-test-secret-key-at-least-32-chars',
            'contract.jwt.issuer' => 'app-api',
            'contract.jwt.audience' => 'app-web',
        ]);

        $service = new JwtService;
        $expired = $service->issueAccessToken($this->sampleUser(), -5);

        try {
            $service->decodeAccessToken($expired);
            $this->fail('Expected ApiException for expired token');
        } catch (ApiException $e) {
            $this->assertSame(401, $e->getStatusCode());
            $this->assertSame(ErrorCodes::TOKEN_EXPIRED, $e->errorCode);
        }
    }

    public function test_rejects_unpinned_algorithms_wrong_issuer_audience_or_short_secret(): void
    {
        $secret = str_repeat('a', 64);
        config([
            'contract.jwt.algorithm' => 'HS256',
            'contract.jwt.secret' => $secret,
            'contract.jwt.issuer' => 'app-api',
            'contract.jwt.audience' => 'app-web',
        ]);

        $service = new JwtService;
        $hs512 = JWT::encode([
            'sub' => '01900000-0000-7000-8000-000000000999',
            'email' => 'jwt.unit@example.com',
            'jti' => '01900000-0000-7000-8000-000000000111',
            'tv' => 1,
            'iss' => 'app-api',
            'aud' => 'app-web',
            'iat' => time(),
            'exp' => time() + 600,
        ], $secret, 'HS512');

        try {
            $service->decodeAccessToken($hs512);
            $this->fail('Expected ApiException for HS512 token');
        } catch (ApiException $e) {
            $this->assertSame(401, $e->getStatusCode());
            $this->assertSame(ErrorCodes::UNAUTHORIZED, $e->errorCode);
        }

        $wrongAudience = JWT::encode([
            'sub' => '01900000-0000-7000-8000-000000000999',
            'email' => 'jwt.unit@example.com',
            'jti' => '01900000-0000-7000-8000-000000000111',
            'tv' => 1,
            'iss' => 'app-api',
            'aud' => 'other-aud',
            'iat' => time(),
            'exp' => time() + 600,
        ], $secret, 'HS256');

        try {
            $service->decodeAccessToken($wrongAudience);
            $this->fail('Expected ApiException for wrong aud');
        } catch (ApiException $e) {
            $this->assertSame(ErrorCodes::UNAUTHORIZED, $e->errorCode);
        }

        $missingExp = JWT::encode([
            'sub' => '01900000-0000-7000-8000-000000000999',
            'email' => 'jwt.unit@example.com',
            'jti' => '01900000-0000-7000-8000-000000000111',
            'tv' => 1,
            'iss' => 'app-api',
            'aud' => 'app-web',
            'iat' => time(),
        ], $secret, 'HS256');

        try {
            $service->decodeAccessToken($missingExp);
            $this->fail('Expected ApiException for token missing exp');
        } catch (ApiException $e) {
            $this->assertSame(ErrorCodes::UNAUTHORIZED, $e->errorCode);
        }

        config(['contract.jwt.secret' => 'too-short']);
        $this->expectException(\RuntimeException::class);
        $service->issueAccessToken($this->sampleUser());
    }
}
