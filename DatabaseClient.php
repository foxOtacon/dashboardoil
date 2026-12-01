<?php
declare(strict_types=1);

/**
 * Client สำหรับเชื่อมต่อฐานข้อมูล bugsolut_appsscript ผ่าน appsscript-api (PostgREST-compatible)
 * อ้างอิงคู่มือ appsscript-api: ใช้ REST API + API Key เท่านั้น (ไม่ใช้ DB user ของ phpMyAdmin)
 */
class DatabaseClient
{
    private string $baseUrl;
    private string $apiKey;
    private bool $usePostOverride;
    private int $timeout;
    private bool $sslVerify = true;
    /** @var mixed CurlHandle|resource|null */
    private $curlHandle = null;

    public function __construct(
        string $baseUrl,
        string $apiKey,
        bool $usePostOverride = false,
        int $timeout = 30
    ) {
        if ($apiKey === '') {
            throw new InvalidArgumentException('API key ห้ามว่าง กรุณาตั้งค่า API_KEY ในไฟล์ .env');
        }

        $this->baseUrl = rtrim($baseUrl, '/');
        $this->apiKey = $apiKey;
        $this->usePostOverride = $usePostOverride;
        $this->timeout = $timeout;
    }

    public function __destruct()
    {
        if ($this->curlHandle !== null) {
            curl_close($this->curlHandle);
            $this->curlHandle = null;
        }
    }

    /**
     * สร้าง instance จากไฟล์ config.php
     */
    public static function fromConfig(string $configPath = __DIR__ . '/config.php'): self
    {
        $config = require $configPath;
        return new self(
            $config['api_url'],
            $config['api_key'],
            (bool)($config['use_post_override'] ?? false),
            (int)($config['timeout'] ?? 30)
        );
    }

    /**
     * อ่านข้อมูล (GET /rest/v1/<table>)
     *
     * @param string $table ชื่อตาราง (case-sensitive, ห้ามขึ้นต้นด้วย _)
     * @param array<string, string|int|array<int, string|int>> $query เช่น ['select' => 'id,"ทะเบียนรถยนต์"', 'order' => 'id.desc', 'limit' => 50]
     * @param array<string, string> $extraHeaders เช่น ['Range' => '0-49']
     * @return array<int, array<string, mixed>>
     */
    public function select(string $table, array $query = [], array $extraHeaders = []): array
    {
        $res = $this->request('GET', $table, $query, null, $extraHeaders);
        return is_array($res['data']) ? $res['data'] : [];
    }

    /**
     * อ่านข้อมูลครบทุกแถวโดยแบ่งดึงทีละหน้า (รองรับกรณีข้อมูลเกิน 1,000 แถว)
     *
     * @param string $table
     * @param array<string, string|int|array<int, string|int>> $query
     * @param int $pageSize
     * @param int $maxPages
     * @return array<int, array<string, mixed>>
     */
    public function selectAll(string $table, array $query = [], int $pageSize = 1000, int $maxPages = 20): array
    {
        $allRows = [];
        for ($page = 0; $page < $maxPages; $page++) {
            $pageQuery = $query;
            $pageQuery['limit'] = $pageSize;
            $pageQuery['offset'] = $page * $pageSize;

            $batch = $this->select($table, $pageQuery);
            if ($batch === []) {
                break;
            }

            foreach ($batch as $row) {
                $allRows[] = $row;
            }

            if (count($batch) < $pageSize) {
                break;
            }
        }

        return $allRows;
    }

    /**
     * ดึงข้อมูลหลาย query พร้อมกันแบบขนาน (Parallel) ด้วย cURL Multi
     * รองรับการแบ่งหน้าอัตโนมัติ (pagination) สำหรับทุก job พร้อมกัน
     *
     * @param array<string, array{table: string, query?: array<string, string|int|array<int, string|int>>, pageSize?: int, maxPages?: int}> $jobs
     * @return array<string, array<int, array<string, mixed>>>
     */
    public function selectAllParallel(array $jobs, int $maxConcurrency = 2): array
    {
        if ($jobs === []) {
            return [];
        }

        if (!function_exists('curl_multi_init') || count($jobs) === 1) {
            $results = [];
            foreach ($jobs as $key => $job) {
                $results[$key] = $this->selectAll(
                    $job['table'],
                    $job['query'] ?? [],
                    (int)($job['pageSize'] ?? 1000),
                    (int)($job['maxPages'] ?? 20)
                );
            }
            return $results;
        }

        $results = [];
        $activeJobs = [];
        foreach ($jobs as $key => $job) {
            $table = $job['table'];
            if ($table !== '' && $table[0] === '_') {
                throw new InvalidArgumentException("ตารางที่ขึ้นต้นด้วย '_' ({$table}) ไม่ถูกเปิดผ่าน API");
            }
            $results[$key] = [];
            $activeJobs[$key] = [
                'table' => $table,
                'query' => $job['query'] ?? [],
                'pageSize' => (int)($job['pageSize'] ?? 1000),
                'maxPages' => (int)($job['maxPages'] ?? 20),
                'page' => 0,
                'retries' => 0,
            ];
        }

        $headerLines = [
            'apikey: ' . $this->apiKey,
            'Authorization: Bearer ' . $this->apiKey,
            'Accept: application/json',
        ];
        $limit = max(1, $maxConcurrency);

        $mh = curl_multi_init();
        try {
            while ($activeJobs !== []) {
                $batchJobs = array_slice($activeJobs, 0, $limit, true);
                $handles = [];
                foreach ($batchJobs as $key => $job) {
                    $pageQuery = $job['query'];
                    $pageQuery['limit'] = $job['pageSize'];
                    $pageQuery['offset'] = $job['page'] * $job['pageSize'];

                    $url = $this->baseUrl . '/rest/v1/' . rawurlencode($job['table'])
                        . '?' . $this->buildQueryString($pageQuery);

                    $ch = curl_init($url);
                    if ($ch === false) {
                        throw new RuntimeException('ไม่สามารถเริ่มต้น cURL ได้');
                    }
                    curl_setopt_array($ch, [
                        CURLOPT_RETURNTRANSFER => true,
                        CURLOPT_CUSTOMREQUEST => 'GET',
                        CURLOPT_TIMEOUT => $this->timeout,
                        CURLOPT_CONNECTTIMEOUT => 10,
                        CURLOPT_FOLLOWLOCATION => false,
                        CURLOPT_ENCODING => '',
                        CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
                        CURLOPT_TCP_KEEPALIVE => 1,
                        CURLOPT_HTTPHEADER => $headerLines,
                        CURLOPT_SSL_VERIFYPEER => $this->sslVerify,
                        CURLOPT_SSL_VERIFYHOST => $this->sslVerify ? 2 : 0,
                    ]);
                    curl_multi_add_handle($mh, $ch);
                    $handles[$key] = $ch;
                }

                do {
                    $mrc = curl_multi_exec($mh, $running);
                    if ($running > 0) {
                        curl_multi_select($mh, 0.2);
                    }
                } while ($running > 0 && $mrc === CURLM_OK);

                $sslRetryKeys = [];
                foreach ($handles as $key => $ch) {
                    $errno = curl_errno($ch);
                    $error = curl_error($ch);
                    $statusCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
                    $rawBody = curl_multi_getcontent($ch);

                    curl_multi_remove_handle($mh, $ch);
                    curl_close($ch);

                    if (($errno === 60 || $errno === 77) && $this->sslVerify) {
                        $sslRetryKeys[] = $key;
                        continue;
                    }

                    // Retry once on transient connection errors (e.g. shared-hosting burst limit)
                    if (in_array($errno, [7, 28, 35, 56], true) && $activeJobs[$key]['retries'] < 1) {
                        $activeJobs[$key]['retries']++;
                        $limit = 1; // back off to sequential for remaining batches
                        continue;
                    }

                    if ($errno !== 0 || $rawBody === null) {
                        throw new RuntimeException("cURL Error ({$errno}): {$error}");
                    }

                    $decoded = $rawBody !== '' ? json_decode($rawBody, true) : [];
                    if ($statusCode >= 300) {
                        $detail = is_array($decoded)
                            ? json_encode($decoded, JSON_UNESCAPED_UNICODE)
                            : substr((string)$rawBody, 0, 300);
                        throw new RuntimeException("API Error HTTP {$statusCode}: {$detail}", $statusCode);
                    }

                    $batch = is_array($decoded) ? $decoded : [];
                    foreach ($batch as $row) {
                        $results[$key][] = $row;
                    }

                    $activeJobs[$key]['page']++;
                    if (count($batch) < $activeJobs[$key]['pageSize'] || $activeJobs[$key]['page'] >= $activeJobs[$key]['maxPages']) {
                        unset($activeJobs[$key]);
                    }
                }

                if ($sslRetryKeys !== []) {
                    $this->sslVerify = false;
                }
            }
        } finally {
            curl_multi_close($mh);
        }

        return $results;
    }

    /**
     * นับจำนวนแถวทั้งหมดที่ตรงเงื่อนไข (HEAD + Prefer: count=exact)
     *
     * @param string $table
     * @param array<string, string|int> $filters
     * @return int
     */
    public function count(string $table, array $filters = []): int
    {
        $res = $this->request('HEAD', $table, $filters, null, [
            'Prefer' => 'count=exact',
        ]);

        // Content-Range มีรูปแบบเช่น "0-9/123" หรือ "*/0"
        $contentRange = $res['headers']['content-range'] ?? '';
        if (preg_match('/\/(\d+)$/', $contentRange, $matches)) {
            return (int)$matches[1];
        }

        return 0;
    }

    /**
     * เพิ่มข้อมูล 1 แถว หรือหลายแถว (POST หรือ PUT + X-HTTP-Method-Override: POST)
     *
     * @param string $table
     * @param array<string, mixed>|array<int, array<string, mixed>> $data
     * @param bool $returnRepresentation คืนค่าแถวที่เพิ่มกลับมาหรือไม่
     * @param bool|null $usePostOverride กำหนด override เฉพาะคำสั่งนี้ (null = ใช้ค่า default ของ client)
     * @return mixed
     */
    public function insert(
        string $table,
        array $data,
        bool $returnRepresentation = true,
        ?bool $usePostOverride = null
    ) {
        $override = $usePostOverride ?? $this->usePostOverride;
        $method = $override ? 'PUT' : 'POST';

        $headers = [];
        if ($returnRepresentation) {
            $headers['Prefer'] = 'return=representation';
        }
        if ($override) {
            $headers['X-HTTP-Method-Override'] = 'POST';
        }

        // ห้ามใส่ filter ใน URL เมื่อใช้ X-HTTP-Method-Override: POST
        $res = $this->request($method, $table, [], $data, $headers);
        return $res['data'];
    }

    /**
     * Upsert ตามคีย์หลัก (Primary Key เท่านั้น)
     *
     * @param string $table
     * @param array<string, mixed>|array<int, array<string, mixed>> $data
     * @param bool $ignoreDuplicates true = ignore-duplicates, false = merge-duplicates
     * @param bool $returnRepresentation
     * @param bool|null $usePostOverride
     * @return mixed
     */
    public function upsert(
        string $table,
        array $data,
        bool $ignoreDuplicates = false,
        bool $returnRepresentation = true,
        ?bool $usePostOverride = null
    ) {
        $override = $usePostOverride ?? $this->usePostOverride;
        $method = $override ? 'PUT' : 'POST';

        $prefer = [
            $ignoreDuplicates ? 'resolution=ignore-duplicates' : 'resolution=merge-duplicates',
        ];
        if ($returnRepresentation) {
            $prefer[] = 'return=representation';
        }

        $headers = [
            'Prefer' => implode(',', $prefer),
        ];
        if ($override) {
            $headers['X-HTTP-Method-Override'] = 'POST';
        }

        $res = $this->request($method, $table, [], $data, $headers);
        return $res['data'];
    }

    /**
     * แก้ไขข้อมูล (PATCH /rest/v1/<table>?<filters>)
     * บังคับต้องระบุ $filters เพื่อป้องกันการแก้ทั้งตารางโดยไม่ได้ตั้งใจ
     *
     * @param string $table
     * @param array<string, string|int> $filters เช่น ['id' => 'eq.123']
     * @param array<string, mixed> $data
     * @param bool $returnRepresentation
     * @return mixed
     */
    public function update(
        string $table,
        array $filters,
        array $data,
        bool $returnRepresentation = true
    ) {
        if ($filters === []) {
            throw new InvalidArgumentException('update() จำเป็นต้องระบุเงื่อนไข $filters อย่างน้อย 1 ข้อ');
        }

        $headers = [];
        if ($returnRepresentation) {
            $headers['Prefer'] = 'return=representation';
        }

        $res = $this->request('PATCH', $table, $filters, $data, $headers);
        return $res['data'];
    }

    /**
     * ลบข้อมูล (DELETE /rest/v1/<table>?<filters>)
     * บังคับต้องระบุ $filters เพื่อป้องกันการลบทั้งตารางโดยไม่ได้ตั้งใจ
     *
     * @param string $table
     * @param array<string, string|int> $filters เช่น ['id' => 'eq.123']
     * @param bool $returnRepresentation
     * @return mixed
     */
    public function delete(
        string $table,
        array $filters,
        bool $returnRepresentation = false
    ) {
        if ($filters === []) {
            throw new InvalidArgumentException('delete() จำเป็นต้องระบุเงื่อนไข $filters อย่างน้อย 1 ข้อ');
        }

        $headers = [];
        if ($returnRepresentation) {
            $headers['Prefer'] = 'return=representation';
        }

        $res = $this->request('DELETE', $table, $filters, null, $headers);
        return $res['data'];
    }

    /**
     * ส่ง HTTP request ไปยัง appsscript-api
     *
     * @param string $method
     * @param string $table
     * @param array<string, string|int> $query
     * @param mixed $body
     * @param array<string, string> $extraHeaders
     * @return array{status: int, headers: array<string, string>, data: mixed, raw: string}
     */
    public function request(
        string $method,
        string $table,
        array $query = [],
        $body = null,
        array $extraHeaders = []
    ): array {
        if ($table !== '' && $table[0] === '_') {
            throw new InvalidArgumentException("ตารางที่ขึ้นต้นด้วย '_' ({$table}) ไม่ถูกเปิดผ่าน API");
        }

        $url = $this->baseUrl . '/rest/v1/' . rawurlencode($table);
        if ($query !== []) {
            $url .= '?' . $this->buildQueryString($query);
        }

        $headers = array_merge([
            'apikey' => $this->apiKey,
            'Authorization' => 'Bearer ' . $this->apiKey,
            'Accept' => 'application/json',
        ], $extraHeaders);

        $jsonPayload = null;
        if ($body !== null) {
            $jsonPayload = json_encode($body, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            $headers['Content-Type'] = 'application/json';
        }

        $headerLines = [];
        foreach ($headers as $name => $value) {
            $headerLines[] = "{$name}: {$value}";
        }

        if (function_exists('curl_init')) {
            $execResult = $this->executeCurl($url, $method, $headerLines, $jsonPayload, $this->sslVerify);

            // บน Windows (XAMPP/WAMP/Laragon) มักไม่มี cacert.pem ทำให้เกิด cURL Error 60/77
            // จำค่า sslVerify = false ไว้ใน instance เพื่อไม่ต้องเสียเวลา retry ซ้ำทุก request
            if ($this->sslVerify && ($execResult['errno'] === 60 || $execResult['errno'] === 77)) {
                $this->sslVerify = false;
                $execResult = $this->executeCurl($url, $method, $headerLines, $jsonPayload, false);
            }

            if ($execResult['errno'] !== 0 || $execResult['body'] === false) {
                throw new RuntimeException("cURL Error ({$execResult['errno']}): {$execResult['error']}");
            }
        } else {
            // Fallback ใช้ PHP HTTP stream เมื่อไม่ได้เปิด extension=curl
            $execResult = $this->executeStream($url, $method, $headerLines, $jsonPayload, $this->sslVerify);
            if ($this->sslVerify && ($execResult['errno'] !== 0 || $execResult['body'] === false)) {
                $this->sslVerify = false;
                $execResult = $this->executeStream($url, $method, $headerLines, $jsonPayload, false);
            }
            if ($execResult['errno'] !== 0 || $execResult['body'] === false) {
                throw new RuntimeException("HTTP Stream Error: {$execResult['error']}");
            }
        }

        $rawBody = (string)$execResult['body'];
        $statusCode = $execResult['status'];
        $responseHeaders = $execResult['headers'];

        $decoded = null;
        if ($rawBody !== '') {
            $jsonDecoded = json_decode($rawBody, true);
            $decoded = (json_last_error() === JSON_ERROR_NONE) ? $jsonDecoded : $rawBody;
        }

        if ($statusCode >= 300) {
            $hint = '';
            if ($statusCode === 401) {
                $hint = ' (API key ผิดหรือไม่ได้ส่ง)';
            } elseif ($statusCode === 403 && $method === 'POST') {
                $hint = ' (อาจถูกไฟร์วอลล์บล็อก POST — ลองเปิด API_USE_POST_OVERRIDE=true เพื่อใช้ PUT + X-HTTP-Method-Override: POST)';
            } elseif ($statusCode === 404) {
                $hint = ' (ไม่พบตาราง หรือชื่อตารางตัวเล็ก/ตัวใหญ่ไม่ตรงกัน)';
            }

            $detail = is_array($decoded)
                ? json_encode($decoded, JSON_UNESCAPED_UNICODE)
                : substr($rawBody, 0, 300);

            throw new RuntimeException("API Error HTTP {$statusCode}{$hint}: {$detail}", $statusCode);
        }

        return [
            'status' => $statusCode,
            'headers' => $responseHeaders,
            'data' => $decoded,
            'raw' => $rawBody,
        ];
    }

    /**
     * @param array<int, string> $headerLines
     * @return array{errno: int, error: string, status: int, headers: array<string, string>, body: string|bool}
     */
    private function executeCurl(
        string $url,
        string $method,
        array $headerLines,
        ?string $jsonPayload,
        bool $verifySsl
    ): array {
        if ($this->curlHandle === null) {
            $ch = curl_init();
            if ($ch === false) {
                throw new RuntimeException('ไม่สามารถเริ่มต้น cURL ได้');
            }
            $this->curlHandle = $ch;
        } else {
            curl_reset($this->curlHandle);
            $ch = $this->curlHandle;
        }

        $responseHeaders = [];
        $curlOptions = [
            CURLOPT_URL => $url,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_TIMEOUT => $this->timeout,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_ENCODING => '',
            CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
            CURLOPT_TCP_KEEPALIVE => 1,
            CURLOPT_HTTPHEADER => $headerLines,
            CURLOPT_SSL_VERIFYPEER => $verifySsl,
            CURLOPT_SSL_VERIFYHOST => $verifySsl ? 2 : 0,
            CURLOPT_HEADERFUNCTION => static function ($ch, string $headerLine) use (&$responseHeaders): int {
                $len = strlen($headerLine);
                $parts = explode(':', $headerLine, 2);
                if (count($parts) === 2) {
                    $responseHeaders[strtolower(trim($parts[0]))] = trim($parts[1]);
                }
                return $len;
            },
        ];

        if ($method === 'HEAD') {
            $curlOptions[CURLOPT_NOBODY] = true;
        }

        if ($jsonPayload !== null) {
            $curlOptions[CURLOPT_POSTFIELDS] = $jsonPayload;
        }

        curl_setopt_array($ch, $curlOptions);

        $rawBody = curl_exec($ch);
        $curlErrNo = curl_errno($ch);
        $curlError = curl_error($ch);
        $statusCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);

        return [
            'errno' => $curlErrNo,
            'error' => $curlError,
            'status' => $statusCode,
            'headers' => $responseHeaders,
            'body' => $rawBody,
        ];
    }

    /**
     * Fallback ส่ง HTTP request ด้วย PHP stream (file_get_contents) กรณีไม่ได้เปิด extension=curl
     *
     * @param array<int, string> $headerLines
     * @return array{errno: int, error: string, status: int, headers: array<string, string>, body: string|bool}
     */
    private function executeStream(
        string $url,
        string $method,
        array $headerLines,
        ?string $jsonPayload,
        bool $verifySsl
    ): array {
        $httpOptions = [
            'method' => $method,
            'header' => implode("\r\n", $headerLines) . "\r\n",
            'timeout' => $this->timeout,
            'ignore_errors' => true,
            'follow_location' => 0,
        ];

        if ($jsonPayload !== null) {
            $httpOptions['content'] = $jsonPayload;
        }

        $context = stream_context_create([
            'http' => $httpOptions,
            'ssl' => [
                'verify_peer' => $verifySsl,
                'verify_peer_name' => $verifySsl,
            ],
        ]);

        $http_response_header = [];
        $rawBody = @file_get_contents($url, false, $context);

        if ($rawBody === false) {
            $lastErr = error_get_last();
            return [
                'errno' => 1,
                'error' => $lastErr['message'] ?? 'ไม่สามารถเชื่อมต่อ API ผ่าน PHP stream ได้ (ตรวจสอบว่าเปิด allow_url_fopen และ extension=openssl ใน php.ini)',
                'status' => 0,
                'headers' => [],
                'body' => false,
            ];
        }

        $statusCode = 0;
        $responseHeaders = [];
        foreach ($http_response_header as $idx => $line) {
            if ($idx === 0 && preg_match('/^HTTP\/\S+\s+(\d{3})/', $line, $m)) {
                $statusCode = (int)$m[1];
                continue;
            }
            $parts = explode(':', $line, 2);
            if (count($parts) === 2) {
                $responseHeaders[strtolower(trim($parts[0]))] = trim($parts[1]);
            }
        }

        return [
            'errno' => 0,
            'error' => '',
            'status' => $statusCode,
            'headers' => $responseHeaders,
            'body' => $rawBody,
        ];
    }

    /**
     * สร้าง query string แบบ RFC 3986 (rawurlencode เพื่อให้ช่องว่างเป็น %20 และ " เป็น %22)
     * รองรับค่าเป็น array กรณีต้องกรองหลายเงื่อนไขบนคอลัมน์เดียวกัน เช่น gte และ lte
     *
     * @param array<string, string|int|array<int, string|int>> $params
     */
    private function buildQueryString(array $params): string
    {
        $pairs = [];
        foreach ($params as $key => $value) {
            $encodedKey = rawurlencode((string)$key);
            if (is_array($value)) {
                foreach ($value as $item) {
                    $pairs[] = $encodedKey . '=' . rawurlencode((string)$item);
                }
            } else {
                $pairs[] = $encodedKey . '=' . rawurlencode((string)$value);
            }
        }
        return implode('&', $pairs);
    }

    /**
     * ตัวช่วยครอบชื่อคอลัมน์ภาษาไทยหรือมีช่องว่างด้วย "..."
     */
    public static function col(string $columnName): string
    {
        return '"' . str_replace('"', '""', $columnName) . '"';
    }
}
