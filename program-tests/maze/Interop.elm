port module Interop exposing (Action, Solution, andThen, exec, forever, map, program, repeat, sequence, succeed)

{-| Passes a call to one of the library's functions to the caller, and returns the reply.

An Elm function can't change anything outside itself, so a call is a value, an `Action`.
`program` hands the actions to the caller one at a time through two ports, and `ports.js` is their JavaScript side.

-}


port interopCall : List String -> Cmd msg


port interopReply : (String -> msg) -> Sub msg


type Action a
    = Done a
    | Call (List String) (String -> Action a)


type alias Solution a =
    Program () (Action a) String


{-| Sends one call with the line of the program that made it, and gives the reply's value.
-}
exec : String -> Int -> List String -> Action String
exec name line args =
    Call (name :: String.fromInt line :: args) Done


succeed : a -> Action a
succeed =
    Done


andThen : (a -> Action b) -> Action a -> Action b
andThen next action =
    case action of
        Done value ->
            next value

        Call call reply ->
            Call call (\value -> andThen next (reply value))


map : (a -> b) -> Action a -> Action b
map change =
    andThen (\value -> Done (change value))


sequence : List (Action ()) -> Action ()
sequence actions =
    List.foldr (\action rest -> andThen (\_ -> rest) action) (Done ()) actions


repeat : Int -> Action a -> Action ()
repeat times action =
    if times <= 0 then
        Done ()

    else
        andThen (\_ -> repeat (times - 1) action) action


forever : Action a -> Action b
forever action =
    andThen (\_ -> forever action) action


{-| Elm drops a command sent from `init`, because no JavaScript is listening yet.
So `ports.js` sends `program_started` itself, and the program starts when that call's reply arrives.
-}
program : Action a -> Solution a
program action =
    Platform.worker
        { init = \_ -> ( Call [] (\_ -> action), Cmd.none )
        , update = \reply waiting -> step reply waiting
        , subscriptions = \_ -> interopReply identity
        }


step : String -> Action a -> ( Action a, Cmd String )
step reply waiting =
    case waiting of
        Done _ ->
            ( waiting, Cmd.none )

        Call _ next ->
            case next reply of
                Done value ->
                    ( Done value, Cmd.none )

                Call call following ->
                    ( Call call following, interopCall call )
