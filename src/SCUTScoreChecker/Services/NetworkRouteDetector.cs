using SCUTScoreChecker.Models;
using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

namespace SCUTScoreChecker.Services
{
    public sealed class NetworkRouteDetector : IDisposable
    {
        private readonly HttpClient _http;
        private readonly Func<RouteEndpoints, CancellationToken, Task<bool>> _probe;
        private readonly bool _ownsHttp;

        public NetworkRouteDetector()
        {
            var handler = new HttpClientHandler
            {
                AllowAutoRedirect = false,
                UseCookies = false,
            };
            _http = new HttpClient(handler) { Timeout = Timeout.InfiniteTimeSpan };
            _probe = ProbeAsync;
            _ownsHttp = true;
        }

        internal NetworkRouteDetector(Func<RouteEndpoints, CancellationToken, Task<bool>> probe)
        {
            _probe = probe;
        }

        public async Task<ConnectionDetectionResult> DetectAsync()
        {
            var checkedAt = DateTime.Now;
            var campusTask = SafeProbeAsync(RouteEndpoints.CampusDirect);
            var webVpnTask = SafeProbeAsync(RouteEndpoints.WebVpn);

            if (await campusTask)
            {
                return new ConnectionDetectionResult
                {
                    Mode = ConnectionMode.CampusDirect,
                    CheckedAt = checkedAt,
                    Message = "已检测到校园网，使用教务直连",
                };
            }

            if (await webVpnTask)
            {
                return new ConnectionDetectionResult
                {
                    Mode = ConnectionMode.WebVpn,
                    CheckedAt = checkedAt,
                    Message = "当前为校外网络，使用 WebVPN",
                };
            }

            return new ConnectionDetectionResult
            {
                Mode = ConnectionMode.Unavailable,
                CheckedAt = checkedAt,
                Message = "校园网与 WebVPN 均不可用",
            };
        }

        private async Task<bool> SafeProbeAsync(RouteEndpoints endpoints)
        {
            using (var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(3)))
            {
                try { return await _probe(endpoints, timeout.Token); }
                catch (OperationCanceledException) { return false; }
                catch (HttpRequestException) { return false; }
                catch { return false; }
            }
        }

        private async Task<bool> ProbeAsync(RouteEndpoints endpoints, CancellationToken cancellationToken)
        {
            using (var request = new HttpRequestMessage(HttpMethod.Head, endpoints.LoginUrl))
            using (var response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellationToken))
            {
                if (endpoints.Mode == ConnectionMode.WebVpn) return true;
                return IsCampusResponse(response);
            }
        }

        internal static bool IsCampusResponse(HttpResponseMessage response)
        {
            if (response == null ||
                (response.StatusCode != HttpStatusCode.OK &&
                 response.StatusCode != HttpStatusCode.Found &&
                 response.StatusCode != HttpStatusCode.Forbidden)) return false;

            var server = response.Headers.Server?.ToString() ?? "";
            var poweredBy = response.Headers.TryGetValues("X-Powered-By", out var values)
                ? string.Join(" ", values)
                : "";
            return server.IndexOf("ZFSOFT", StringComparison.OrdinalIgnoreCase) >= 0 ||
                   poweredBy.IndexOf("Servlet", StringComparison.OrdinalIgnoreCase) >= 0;
        }

        public void Dispose()
        {
            if (_ownsHttp) _http.Dispose();
        }
    }
}
