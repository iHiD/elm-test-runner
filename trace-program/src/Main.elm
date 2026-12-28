port module Main exposing (main)

{-| Reads a program on the input port, and writes the JSON list of insertions, or an error, on the output port.
-}

import TraceProgram


port input : (String -> msg) -> Sub msg


port output : { ok : Bool, text : String } -> Cmd msg


main : Program () () String
main =
    Platform.worker
        { init = always ( (), Cmd.none )
        , subscriptions = \_ -> input identity
        , update =
            \source _ ->
                case TraceProgram.insertions source of
                    Ok text ->
                        ( (), output { ok = True, text = text } )

                    Err text ->
                        ( (), output { ok = False, text = text } )
        }
