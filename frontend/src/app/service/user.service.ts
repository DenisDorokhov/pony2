import {inject, Injectable} from '@angular/core';
import {Observable} from 'rxjs';
import {
  CurrentUserUpdateCommandDto,
  OpenSubsonicApiKeyDto,
  UserCreateCommandDto,
  UserDto,
  UserPageDto,
  UserUpdateCommandDto
} from '../domain/user.dto';
import {HttpClient} from '@angular/common/http';
import {catchError} from 'rxjs/operators';
import {ErrorDto} from '../domain/common.dto';

@Injectable({
  providedIn: 'root'
})
export class UserService {

  private readonly httpClient = inject(HttpClient);

  getAllUsers(pageIndex = 0, pageSize = 30): Observable<UserPageDto> {
    return this.httpClient.get<UserPageDto>('/api/admin/users', { params: {pageIndex, pageSize} });
  }

  getUserById(id: string): Observable<UserDto> {
    return this.httpClient.get<UserDto>('/api/admin/users/' + encodeURIComponent(id));
  }

  updateUser(command: UserUpdateCommandDto): Observable<UserDto> {
    return this.httpClient.put<UserDto>('/api/admin/users/' + command.id, command).pipe(
      catchError(ErrorDto.observableFromHttpErrorResponse)
    );
  }

  createUser(command: UserCreateCommandDto): Observable<UserDto> {
    return this.httpClient.post<UserDto>('/api/admin/users', command).pipe(
      catchError(ErrorDto.observableFromHttpErrorResponse)
    );
  }

  deleteUser(id: string): Observable<UserDto> {
    return this.httpClient.delete<UserDto>('/api/admin/users/' + id);
  }

  updateCurrentUser(command: CurrentUserUpdateCommandDto): Observable<UserDto> {
    return this.httpClient.put<UserDto>('/api/user', command).pipe(
      catchError(ErrorDto.observableFromHttpErrorResponse)
    );
  }

  generateCurrentUserOpenSubsonicApiKey(): Observable<OpenSubsonicApiKeyDto> {
    return this.httpClient.get<OpenSubsonicApiKeyDto>('/api/user/openSubsonicApiKey');
  }
}
