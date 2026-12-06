import {HttpErrorResponse, HttpHeaders, HttpRequest, HttpResponse} from '@angular/common/http';
import {Injectable} from '@angular/core';
import {CapacitorHttp, HttpOptions} from '@capacitor/core';
import {ErrorDto} from '../../domain/common.dto';

@Injectable({
  providedIn: 'root'
})
export class NativeHttpService {

  async request<T>(request: HttpRequest<unknown>): Promise<HttpResponse<T>> {
    const options = await this.createRequestOptions(request);
    try {
      const response = await CapacitorHttp.request(options);
      const result = {
        status: response.status,
        headers: new HttpHeaders(response.headers),
        url: response.url,
      };
      if (response.status < 200 || response.status >= 300) {
        const error = response.status === 401 && typeof response.data?.code !== 'string'
          ? ErrorDto.authenticationFailed() : response.data;
        throw new HttpErrorResponse({...result, error});
      }
      const body = response.status === 204 ? null : response.data;
      return new HttpResponse<T>({...result, body});
    } catch (error) {
      if (error instanceof HttpErrorResponse) {
        throw error;
      }
      throw new HttpErrorResponse({url: request.url, error: String(error)});
    }
  }

  private async createRequestOptions(request: HttpRequest<unknown>): Promise<HttpOptions> {
    const headers: Record<string, string> = {};
    for (const key of request.headers.keys()) {
      headers[key] = request.headers.getAll(key)!.join(', ');
    }
    const options: HttpOptions = {
      method: request.method,
      url: request.urlWithParams,
      headers,
      disableRedirects: true,
      responseType: request.responseType,
      connectTimeout: request.timeout,
      readTimeout: request.timeout,
    };
    if (request.body instanceof FormData) {
      // Let the WebView encode filenames, UTF-8 fields and the multipart boundary together.
      const form = new Response(request.body);
      headers['Content-Type'] = form.headers.get('Content-Type')!;
      options.dataType = 'file';
      options.data = await this.readBase64(await form.blob());
    } else if (request.body !== null) {
      headers['Content-Type'] ??= request.detectContentTypeHeader() ?? 'application/octet-stream';
      options.data = request.serializeBody();
    }
    return options;
  }

  private readBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const url = reader.result as string;
        resolve(url.substring(url.indexOf(',') + 1));
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
}
